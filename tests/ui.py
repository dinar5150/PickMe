"""Browser regression checks. Run with python tests/ui.py."""
from pathlib import Path
import os

from playwright.sync_api import sync_playwright, expect

index = Path(__file__).resolve().parents[1] / 'index.html'


def layout(page):
    return page.evaluate("""() => ['.deck','#play','#time'].map(selector=>{
      const {x,y,width,height}=document.querySelector(selector).getBoundingClientRect();
      return [x,y+scrollY,width,height];
    })""")


def check_logo(page):
    page.wait_for_function('''() => {
      const img = document.querySelector('.brand img');
      const icon = document.querySelector('link[rel=icon]');
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
      return img.complete && img.naturalWidth > 0 && img.currentSrc === icon.href
        && decodeURIComponent(icon.href).includes('fill="' + accent + '"');
    }''')


def check_layout(page):
    for width in [320, 390, 731, 768, 901, 1024, 1360]:
        page.set_viewport_size(dict(width=width, height=920))
        for mode in ['classic', 'gap', 'speed', 'interval']:
            page.click(f'[data-mode={mode}]')
            before = layout(page)
            page.click('summary')
            assert layout(page) == before, (mode, width, 'mixer moved timer')
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), (mode, width)
            page.click('summary')


def check_session(page):
    page.click('#play')
    page.wait_for_function("document.title.startsWith('02:59')")
    page.click('#theme')
    page.click('summary')
    page.press('#clickLevel', 'ArrowRight')
    expect(page.locator('output[for=clickLevel]')).to_have_text('81%')
    page.click('#skip')
    expect(page.locator('#phase')).to_have_text('Отдых')
    page.click('nav a[href="#resources"]')
    expect(page.locator('#links a')).to_have_count(3)
    expect(page.locator('#play')).to_be_visible()
    expect(page.locator('#play')).to_have_text('Пауза')
    page.keyboard.press('Space')
    expect(page.locator('#play')).to_have_text('Продолжить')
    page.click('#reset')
    page.click('[data-delta="1"]')
    page.keyboard.press('Space')
    expect(page.locator('#play')).to_have_text('Пауза')
    page.click('#reset')
    page.reload()
    expect(page.locator('html')).to_have_attribute('data-theme','light')
    expect(page.locator('#clickLevel')).to_have_value('81')
    page.click('nav a[href="#practice"]')
    work=page.locator('[data-field=work]')
    work.fill('00:00')
    work.press('Enter')
    expect(page.locator('#error')).to_be_visible()
    work.fill('00:02')
    work.press('Enter')
    expect(page.locator('#error')).to_be_hidden()
    page.click('#play')
    page.wait_for_function("document.title.includes('Отдых')")
    page.click('#reset')


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    page = browser.new_page(color_scheme='dark')
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(index.as_uri())
    expect(page.locator('html')).to_have_attribute('data-theme','dark')
    page.emulate_media(color_scheme='light')
    expect(page.locator('html')).to_have_attribute('data-theme','light')
    page.emulate_media(color_scheme='dark')
    expect(page.locator('html')).to_have_attribute('data-theme','dark')
    expect(page.locator('.brand')).to_have_text('PickMe')
    page.set_viewport_size(dict(width=320, height=800))
    page.click('#appearance')
    expect(page.locator('input[value=pink]')).to_be_checked()
    check_logo(page)
    for color in ['blue', 'lime', 'mint', 'peach', 'pink', 'violet']:
        page.check(f'input[value={color}]')
        check_logo(page)
    page.click('#appearancePanel button')
    page.reload()
    page.click('#appearance')
    expect(page.locator('input[value=violet]')).to_be_checked()
    check_logo(page)
    page.keyboard.press('Escape')
    expect(page.locator('#appearancePanel')).to_be_hidden()
    check_layout(page)
    check_session(page)
    assert not errors, errors
    print('UI checks passed')
