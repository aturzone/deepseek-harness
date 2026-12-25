/*
 * subprocess-exec: one-shot Linux launch bootstrap.
 *
 * Consumes one private launch request, restores the target's working
 * directory, environment, descriptor flags, and signal state, and replaces
 * itself with the target through execve(2). The process ID, session, and
 * controlling terminal therefore stay those of the launcher.
 *
 *   DSH_SUBPROCESS_RUNNER=<absolute dir>/launch-request.json \
 *     subprocess-exec -- <argv>...
 *
 * Every failure exits 127 without running the target, and is published as
 * `startup-error.json` beside the request when that file can be created.
 * Nothing is written to the standard streams, which belong to the target.
 *
 * The request carries the target's complete environment. This file must never
 * print, log, or copy request content; the invalid-request error is a fixed
 * string for that reason.
 *
 * Plain C11 over libc (musl, linked statically). The request fields, target
 * state, and failure rules are defined in `docs/subprocess-exec-contract.md`.
 */

#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#define EXIT_STARTUP_FAILURE 127
#define CONTROL_FD 7

static const char REQUEST_ENV[] = "DSH_SUBPROCESS_RUNNER";
static const char REQUEST_NAME[] = "/launch-request.json";
static const char ERROR_NAME[] = "/startup-error.json";
static const char DEFAULT_PATH[] = "/usr/bin:/bin";
static const char INVALID_REQUEST[] = "subprocess runner received an invalid Linux launch request";

/* ---- Startup errors ---- */

/*
 * Every error name Node reports for a Linux errno, because the host matches
 * `code` against Node's names. musl has no strerrorname_np.
 */
#define ERRNO_NAMES(X) \
  X(E2BIG) X(EACCES) X(EADDRINUSE) X(EADDRNOTAVAIL) X(EAFNOSUPPORT) X(EAGAIN) \
  X(EALREADY) X(EBADF) X(EBUSY) X(ECANCELED) X(ECONNABORTED) X(ECONNREFUSED) \
  X(ECONNRESET) X(EDESTADDRREQ) X(EEXIST) X(EFAULT) X(EFBIG) X(EHOSTDOWN) \
  X(EHOSTUNREACH) X(EILSEQ) X(EINTR) X(EINVAL) X(EIO) X(EISCONN) X(EISDIR) \
  X(ELOOP) X(EMFILE) X(EMLINK) X(EMSGSIZE) X(ENAMETOOLONG) X(ENETDOWN) \
  X(ENETUNREACH) X(ENFILE) X(ENOBUFS) X(ENODATA) X(ENODEV) X(ENOENT) \
  X(ENOEXEC) X(ENOMEM) X(ENONET) X(ENOPROTOOPT) X(ENOSPC) X(ENOSYS) \
  X(ENOTCONN) X(ENOTDIR) X(ENOTEMPTY) X(ENOTSOCK) X(ENOTSUP) X(ENOTTY) \
  X(ENXIO) X(EOVERFLOW) X(EPERM) X(EPIPE) X(EPROTO) X(EPROTONOSUPPORT) \
  X(EPROTOTYPE) X(ERANGE) X(EREMOTEIO) X(EROFS) X(ESHUTDOWN) \
  X(ESOCKTNOSUPPORT) X(ESPIPE) X(ESRCH) X(ETIMEDOUT) X(ETXTBSY) X(EUNATCH) \
  X(EXDEV)

static const char *errno_name(int error) {
  static char unknown[48];
  switch (error) {
#define ERRNO_CASE(name) case name: return #name;
    ERRNO_NAMES(ERRNO_CASE)
#undef ERRNO_CASE
    default:
      snprintf(unknown, sizeof unknown, "Unknown system error -%d", error);
      return unknown;
  }
}

/* Absolute path of startup-error.json; NULL until the locator is validated. */
static char *error_path;

/* Write the concatenation of `parts` (NULL-terminated) as one JSON string. */
static void write_json_string(FILE *out, const char *const *parts) {
  fputc('"', out);
  for (; *parts != NULL; parts++) {
    for (const unsigned char *at = (const unsigned char *)*parts; *at != '\0'; at++) {
      if (*at == '"' || *at == '\\') {
        fputc('\\', out);
        fputc(*at, out);
      } else if (*at < 0x20) {
        fprintf(out, "\\u%04x", *at);
      } else {
        fputc(*at, out);
      }
    }
  }
  fputc('"', out);
}

#define JSON_STRING(out, ...) write_json_string((out), (const char *const[]){ __VA_ARGS__, NULL })

/* Create the private error file and write everything up to the message value. */
static FILE *open_error(void) {
  int fd = open(error_path, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, 0600);
  FILE *out = fd < 0 ? NULL : fdopen(fd, "w");
  if (out == NULL) _exit(EXIT_STARTUP_FAILURE);
  fputs("{\"type\":\"error\",\"error\":{\"name\":\"Error\",\"message\":", out);
  return out;
}

/*
 * A partly written file stays in place: the host rejects it as an invalid
 * startup error, whereas a missing one would make exit 127 look like the
 * target's own status.
 */
static _Noreturn void finish_error(FILE *out) {
  fputs("}}", out);
  fclose(out);
  _exit(EXIT_STARTUP_FAILURE);
}

static _Noreturn void fail_message(const char *message) {
  FILE *out = open_error();
  JSON_STRING(out, message);
  finish_error(out);
}

/* The request file itself could not be read or removed. */
static _Noreturn void fail_request(int error, const char *operation, const char *path) {
  const char *code = errno_name(error);
  FILE *out = open_error();
  JSON_STRING(out, code, ": launch request unavailable, ", operation, " '", path, "'");
  fputs(",\"code\":", out);
  JSON_STRING(out, code);
  fputs(",\"syscall\":", out);
  JSON_STRING(out, operation);
  fputs(",\"path\":", out);
  JSON_STRING(out, path);
  finish_error(out);
}

/* The target could not be started; same fields as Node's spawn error. */
static _Noreturn void fail_spawn(int error, const char *program) {
  const char *code = errno_name(error);
  FILE *out = open_error();
  JSON_STRING(out, "spawn ", program, " ", code);
  fputs(",\"code\":", out);
  JSON_STRING(out, code);
  fputs(",\"syscall\":", out);
  JSON_STRING(out, "spawn ", program);
  fputs(",\"path\":", out);
  JSON_STRING(out, program);
  finish_error(out);
}

/* ---- Request parsing ---- */

/* Unread request bytes: [at, end). */
struct json {
  char *at;
  char *end;
};

static _Noreturn void reject(void) { fail_message(INVALID_REQUEST); }

/* Reject truncated, overlong, surrogate, and out-of-range UTF-8 sequences. */
static int valid_utf8(const char *text, size_t length) {
  const unsigned char *at = (const unsigned char *)text;
  const unsigned char *end = at + length;
  while (at < end) {
    unsigned char lead = *at++;
    if (lead < 0x80) continue;
    int trailing = lead >= 0xC2 && lead <= 0xDF ? 1 : lead >= 0xE0 && lead <= 0xEF ? 2 : lead >= 0xF0 && lead <= 0xF4 ? 3 : 0;
    if (trailing == 0 || end - at < trailing) return 0;
    if ((lead == 0xE0 && at[0] < 0xA0) || (lead == 0xED && at[0] > 0x9F)
      || (lead == 0xF0 && at[0] < 0x90) || (lead == 0xF4 && at[0] > 0x8F)) return 0;
    for (; trailing > 0; trailing--) {
      if ((*at++ & 0xC0) != 0x80) return 0;
    }
  }
  return 1;
}

static void skip_space(struct json *in) {
  while (in->at < in->end && (*in->at == ' ' || *in->at == '\t' || *in->at == '\n' || *in->at == '\r')) in->at++;
}

/* Consume `token` if it is next. */
static int accept(struct json *in, char token) {
  skip_space(in);
  if (in->at == in->end || *in->at != token) return 0;
  in->at++;
  return 1;
}

static void expect(struct json *in, char token) {
  if (!accept(in, token)) reject();
}

static unsigned read_hex4(struct json *in) {
  unsigned value = 0;
  if (in->end - in->at < 4) reject();
  for (int digit = 0; digit < 4; digit++) {
    char c = *in->at++;
    value <<= 4;
    if (c >= '0' && c <= '9') value |= (unsigned)(c - '0');
    else if (c >= 'a' && c <= 'f') value |= (unsigned)(c - 'a' + 10);
    else if (c >= 'A' && c <= 'F') value |= (unsigned)(c - 'A' + 10);
    else reject();
  }
  return value;
}

/*
 * Decode the code point after `\u`. An unpaired surrogate becomes U+FFFD, the
 * substitution Node makes when it converts such a string to UTF-8.
 */
static unsigned read_escaped_code_point(struct json *in) {
  unsigned first = read_hex4(in);
  if (first < 0xD800 || first > 0xDFFF) return first;
  if (first <= 0xDBFF && in->end - in->at >= 2 && in->at[0] == '\\' && in->at[1] == 'u') {
    char *second_escape = in->at;
    in->at += 2;
    unsigned second = read_hex4(in);
    if (second >= 0xDC00 && second <= 0xDFFF) return 0x10000 + ((first - 0xD800) << 10) + (second - 0xDC00);
    in->at = second_escape;
  }
  return 0xFFFD;
}

static char *put_utf8(char *out, unsigned code_point) {
  if (code_point < 0x80) {
    *out++ = (char)code_point;
  } else if (code_point < 0x800) {
    *out++ = (char)(0xC0 | code_point >> 6);
    *out++ = (char)(0x80 | (code_point & 0x3F));
  } else if (code_point < 0x10000) {
    *out++ = (char)(0xE0 | code_point >> 12);
    *out++ = (char)(0x80 | (code_point >> 6 & 0x3F));
    *out++ = (char)(0x80 | (code_point & 0x3F));
  } else {
    *out++ = (char)(0xF0 | code_point >> 18);
    *out++ = (char)(0x80 | (code_point >> 12 & 0x3F));
    *out++ = (char)(0x80 | (code_point >> 6 & 0x3F));
    *out++ = (char)(0x80 | (code_point & 0x3F));
  }
  return out;
}

/*
 * Decode the next JSON string to `out`, NUL-terminate it, and return the
 * address of the terminator. `out` points into the request buffer at or before
 * the opening quote. Decoded text is never longer than its JSON source, so
 * writes stay behind the read position.
 */
static char *decode_string(struct json *in, char *out) {
  expect(in, '"');
  for (;;) {
    if (in->at == in->end) reject();
    unsigned char c = (unsigned char)*in->at++;
    if (c == '"') break;
    if (c < 0x20) reject();
    if (c != '\\') {
      *out++ = (char)c;
      continue;
    }
    if (in->at == in->end) reject();
    switch (*in->at++) {
      case '"': *out++ = '"'; break;
      case '\\': *out++ = '\\'; break;
      case '/': *out++ = '/'; break;
      case 'b': *out++ = '\b'; break;
      case 'f': *out++ = '\f'; break;
      case 'n': *out++ = '\n'; break;
      case 'r': *out++ = '\r'; break;
      case 't': *out++ = '\t'; break;
      case 'u': {
        unsigned code_point = read_escaped_code_point(in);
        /* A C string cannot carry NUL; truncating the value would change it. */
        if (code_point == 0) reject();
        out = put_utf8(out, code_point);
        break;
      }
      default: reject();
    }
  }
  *out = '\0';
  return out;
}

/* Decode the next string in place; `*terminator` receives its NUL address. */
static char *read_string(struct json *in, char **terminator) {
  skip_space(in);
  char *start = in->at;
  *terminator = decode_string(in, start);
  return start;
}

struct request {
  const char *cwd;
  char **env;  /* NULL-terminated `name=value` strings; NULL until read */
  const char *path; /* value of PATH, or NULL */
  int pipe_fd[3];
  int control;
};

/*
 * Read the env object. Entries are built in place: `=` replaces the name's
 * closing quote and the value is decoded directly after it. As in JSON.parse,
 * a repeated name keeps its first position and takes its last value.
 */
static void read_env(struct json *in, struct request *request) {
  /* The shortest entry, `"":""`, takes 5 bytes. */
  size_t capacity = (size_t)(in->end - in->at) / 5 + 2;
  char **env = calloc(capacity, sizeof *env);
  size_t *name_lengths = calloc(capacity, sizeof *name_lengths);
  size_t count = 0;
  if (env == NULL || name_lengths == NULL) fail_message("subprocess runner ran out of memory");
  request->path = NULL;
  expect(in, '{');
  if (!accept(in, '}')) {
    do {
      char *equals;
      char *entry = read_string(in, &equals);
      size_t name_length = (size_t)(equals - entry);
      *equals = '=';
      expect(in, ':');
      decode_string(in, equals + 1);
      size_t slot = 0;
      while (slot < count
        && (name_lengths[slot] != name_length || memcmp(env[slot], entry, name_length) != 0)) slot++;
      if (slot == count) name_lengths[count++] = name_length;
      env[slot] = entry;
      if (name_length == 4 && memcmp(entry, "PATH", 4) == 0) request->path = equals + 1;
    } while (accept(in, ','));
    expect(in, '}');
  }
  free(name_lengths);
  request->env = env;
}

static void read_pipe_fds(struct json *in, struct request *request) {
  memset(request->pipe_fd, 0, sizeof request->pipe_fd);
  expect(in, '[');
  if (accept(in, ']')) return;
  do {
    skip_space(in);
    if (in->at == in->end || *in->at < '0' || *in->at > '2') reject();
    request->pipe_fd[*in->at++ - '0'] = 1;
  } while (accept(in, ','));
  expect(in, ']');
}

/* Decode `text` in place. Unknown fields, wrong types, and missing cwd or env are rejected. */
static struct request parse_request(char *text, size_t length) {
  struct json in = { .at = text, .end = text + length };
  struct request request = { 0 };
  char *terminator;
  if (!valid_utf8(text, length)) reject();
  expect(&in, '{');
  do {
    const char *name = read_string(&in, &terminator);
    expect(&in, ':');
    if (strcmp(name, "cwd") == 0) {
      request.cwd = read_string(&in, &terminator);
    } else if (strcmp(name, "env") == 0) {
      read_env(&in, &request);
    } else if (strcmp(name, "pipeFds") == 0) {
      read_pipe_fds(&in, &request);
    } else if (strcmp(name, "control") == 0) {
      if (strcmp(read_string(&in, &terminator), "pipe") != 0) reject();
      request.control = 1;
    } else {
      reject();
    }
  } while (accept(&in, ','));
  expect(&in, '}');
  skip_space(&in);
  if (in.at != in.end || request.cwd == NULL || request.env == NULL) reject();
  return request;
}

/* Read and remove the one-shot request; it is gone before it is parsed. */
static char *consume_request(const char *path, size_t *length) {
  int fd = open(path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW);
  struct stat info;
  if (fd < 0) fail_request(errno, "open", path);
  if (fstat(fd, &info) != 0) fail_request(errno, "fstat", path);
  if (!S_ISREG(info.st_mode)) fail_request(EINVAL, "open", path);
  size_t size = (size_t)info.st_size;
  char *text = malloc(size + 1);
  if (text == NULL) fail_request(ENOMEM, "read", path);
  size_t filled = 0;
  while (filled < size) {
    ssize_t count = read(fd, text + filled, size - filled);
    if (count < 0) fail_request(errno, "read", path);
    if (count == 0) break;
    filled += (size_t)count;
  }
  close(fd);
  if (unlink(path) != 0) fail_request(errno, "unlink", path);
  *length = filled;
  return text;
}

/* ---- Target state ---- */

/*
 * Give closed standard streams /dev/null, as Node does at startup, so that
 * files opened below never land on descriptors 0 to 2.
 */
static void fill_standard_streams(void) {
  for (int fd = 0; fd <= 2; fd++) {
    if (fcntl(fd, F_GETFD) >= 0) continue;
    if (open("/dev/null", O_RDWR) != fd) _exit(EXIT_STARTUP_FAILURE);
  }
}

/*
 * Mark inherited descriptors close-on-exec. The range matches libuv's
 * uv_disable_stdio_inheritance, which Node applies at startup: the first 16
 * unconditionally, then up to the first closed one.
 */
static void close_inherited_on_exec(void) {
  for (int fd = 3;; fd++) {
    int flags = fcntl(fd, F_GETFD);
    if (flags < 0 && fd > 15) return;
    if (flags >= 0) fcntl(fd, F_SETFD, flags | FD_CLOEXEC);
  }
}

/* Clear one descriptor flag; returns 0 on success, else errno. */
static int clear_flag(int fd, int get, int set, int flag) {
  int flags = fcntl(fd, get);
  if (flags < 0) return errno;
  return (flags & flag) != 0 && fcntl(fd, set, flags & ~flag) < 0 ? errno : 0;
}

/*
 * Keep the standard streams and requested control pipe open across execve,
 * and make child-owned pipes blocking. O_NONBLOCK belongs to the open file
 * description, so streams shared with the host are left alone.
 */
static int prepare_descriptors(const struct request *request) {
  int error = 0;
  close_inherited_on_exec();
  for (int fd = 0; fd <= 2 && error == 0; fd++) error = clear_flag(fd, F_GETFD, F_SETFD, FD_CLOEXEC);
  if (request->control && error == 0) error = clear_flag(CONTROL_FD, F_GETFD, F_SETFD, FD_CLOEXEC);
  for (int fd = 0; fd <= 2 && error == 0; fd++) {
    if (request->pipe_fd[fd]) error = clear_flag(fd, F_GETFL, F_SETFL, O_NONBLOCK);
  }
  return error;
}

/* Default dispositions for the standard signals and an empty mask. */
static void reset_signals(void) {
  struct sigaction action = { .sa_handler = SIG_DFL };
  sigset_t none;
  /* SIGKILL and SIGSTOP refuse the call and are always at their default. */
  for (int number = 1; number < 32; number++) sigaction(number, &action, NULL);
  sigemptyset(&none);
  sigprocmask(SIG_SETMASK, &none, NULL);
}

/* ---- Execution ---- */

/* Replace the process image; returns errno. A file without a recognized format runs through /bin/sh. */
static int exec_file(char *file, char **argv, size_t argc, char **env) {
  execve(file, argv, env);
  if (errno != ENOEXEC) return errno;
  char **shell_argv = calloc(argc + 2, sizeof *shell_argv);
  if (shell_argv == NULL) return ENOMEM;
  shell_argv[0] = "/bin/sh";
  shell_argv[1] = file;
  memcpy(shell_argv + 2, argv + 1, (argc - 1) * sizeof *argv);
  execve(shell_argv[0], shell_argv, env);
  int error = errno;
  free(shell_argv);
  return error;
}

/* Append `length` bytes, then one `/` unless the path already ends with one. */
static char *append_directory(char *path, char *end, const char *text, size_t length) {
  end = mempcpy(end, text, length);
  if (end == path || end[-1] != '/') *end++ = '/';
  return end;
}

/*
 * Resolve and execute the target; returns the errno to report. Relative and
 * empty PATH entries are joined to the absolute working directory because the
 * joined path is visible to scripts as $0.
 */
static int exec_target(const struct request *request, const char *cwd, char **argv, size_t argc) {
  char *program = argv[0];
  if (strchr(program, '/') != NULL) return exec_file(program, argv, argc, request->env);
  const char *path = request->path == NULL ? DEFAULT_PATH : request->path;
  char *candidate = malloc(strlen(cwd) + strlen(path) + strlen(program) + 3);
  if (candidate == NULL) return ENOMEM;
  int result = ENOENT;
  for (const char *entry = path;;) {
    size_t length = strcspn(entry, ":");
    char *end = candidate;
    if (entry[0] != '/') end = append_directory(candidate, end, cwd, strlen(cwd));
    end = append_directory(candidate, end, entry, length);
    strcpy(end, program);
    int error = exec_file(candidate, argv, argc, request->env);
    if (error == EACCES) result = EACCES;
    else if (error != ENOENT && error != ENOTDIR) return error;
    if (entry[length] == '\0') return result;
    entry += length + 1;
  }
}

int main(int argc, char **argv) {
  static char cwd[PATH_MAX];
  fill_standard_streams();

  const char *locator = getenv(REQUEST_ENV);
  size_t locator_length = locator == NULL ? 0 : strlen(locator);
  size_t name_length = sizeof REQUEST_NAME - 1;
  if (locator_length < name_length || locator[0] != '/'
    || strcmp(locator + locator_length - name_length, REQUEST_NAME) != 0) return EXIT_STARTUP_FAILURE;
  size_t directory_length = locator_length - name_length;
  error_path = malloc(directory_length + sizeof ERROR_NAME);
  if (error_path == NULL) return EXIT_STARTUP_FAILURE;
  memcpy(error_path, locator, directory_length);
  memcpy(error_path + directory_length, ERROR_NAME, sizeof ERROR_NAME);

  if (argc < 3 || strcmp(argv[1], "--") != 0) {
    fail_message("subprocess runner requires target argv after a private -- delimiter");
  }
  char **target = argv + 2;

  size_t length;
  char *text = consume_request(locator, &length);
  struct request request = parse_request(text, length);

  if (chdir(request.cwd) != 0 || getcwd(cwd, sizeof cwd) == NULL) fail_spawn(errno, target[0]);
  int error = prepare_descriptors(&request);
  if (error != 0) fail_spawn(error, target[0]);
  reset_signals();
  fail_spawn(exec_target(&request, cwd, target, (size_t)argc - 2), target[0]);
}
