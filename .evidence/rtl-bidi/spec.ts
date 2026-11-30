/** Mixed-direction content in an English (LTR) shell: document stays LTR, a draft selects its own direction. */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { launchWebScaffold } from './scaffold.ts'
import { connectFreshWorkspace } from './support.ts'

const OUT = process.env.RTL_OUT ?? '/home/atur/Workspace/deepseek-harness/.tools/rtl-bidi'
const CHROME = process.env.RTL_CHROMIUM ?? '/home/atur/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'

it('keeps the English shell LTR while a draft selects its own direction', async () => {
  const scaffold = await launchWebScaffold({
    extraOverlayPath: new URL('./pin-browse-picker.overlay.yml', import.meta.url).pathname,
  })
  const browser = await chromium.launch({ executablePath: CHROME })
  onTestFinished(async () => {
    await browser.close()
    await scaffold.close()
  })
  await mkdir(OUT, { recursive: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  await page.goto(scaffold.authenticatedUrl)
  await page.waitForLoadState('networkidle')
  await connectFreshWorkspace(page, scaffold.workspaceCwd)

  const composer = page.locator('[data-composer-input]')
  const editable = composer.and(page.locator('[contenteditable="true"]'))
  await editable.waitFor({ timeout: 15_000 })

  async function draft(text: string, shot: string, probe: string): Promise<string> {
    await editable.click()
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.press('Backspace')
    await page.keyboard.type(text)
    await expect.poll(() => composer.textContent()).toContain(probe)
    const dir = await page.evaluate(() => {
      const element = [...document.querySelectorAll('[contenteditable="true"] *[dir]')]
        .find(candidate => (candidate.textContent ?? '').length > 0)
      return element === undefined ? null : {
        attribute: element.getAttribute('dir'),
        computed: getComputedStyle(element).direction,
      }
    })
    await page.screenshot({ path: join(OUT, shot) })
    return dir === null ? 'none' : `${dir.attribute}/${dir.computed}`
  }

  // The document direction is language-driven and must stay LTR for English.
  expect(await page.evaluate(() => document.documentElement.dir)).toBe('ltr')
  const persianFirst = await draft('این یک خط فارسی است — mixed English 123', '01-ltr-persian-first.png', 'فارسی')
  const englishFirst = await draft('English first — فارسی در میان — English again', '02-ltr-english-first.png', 'English')
  expect(await page.evaluate(() => document.documentElement.dir)).toBe('ltr')
  expect(persianFirst).toBe('auto/rtl')
  expect(englishFirst).toBe('auto/ltr')
  await writeFile(join(OUT, 'metrics.json'), JSON.stringify({ documentDir: 'ltr', persianFirst, englishFirst }, null, 2))
})
