const path = require('node:path');
const assert = require('node:assert/strict');
exports.mock = body => {
    body = body.replace('from(table){return', 'from(table){if(table==="settling_attempts")return {select(){return this},eq(){return this},gte(){return this},order(){return this},limit(){return {data:[]}},data:location.search.includes("sample")?[6,9,15,4,18,12].map((m,i)=>({id:i,started_at:new Date(Date.now()-(6-i)*86400000).toISOString(),ended_at:new Date(Date.now()-(6-i)*86400000+m*60000).toISOString(),status:i===2?"interrupted":"success"})):[]};return');
    return body;
};
exports.check = async function (page, base, output, errors) {
    page.on("response", r => { if(r.status()>=400) console.log(r.status(),r.url()); });
    page.on('pageerror', e => console.log(e.message));
    page.setDefaultTimeout(5000);
    const capture = async (name) => { await page.waitForTimeout(100); await page.screenshot({ path: path.join(output, name + '.png'), fullPage: true }); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, name); console.log(name); };
    for (const [width, height] of [[390, 844], [320, 568], [375, 667], [414, 896], [430, 932], [768, 1024], [1280, 900]]) {
        await page.setViewportSize({ width, height });
        for (const theme of ['dark', 'light'])
            for (const lang of ['no', 'en']) {
                const name = width + '-' + theme + '-' + lang + '-';
                const goto = async (route, params = '') => { await page.goto(base + route + '?theme=' + theme + '&lang=' + lang + '&' + params); await page.waitForTimeout(300); };
                await page.evaluate(() => { try {
                    localStorage.clear();
                }
                catch { } });
                await goto('/', 'clock=awake');
                await page.waitForSelector('.dial-center:enabled');
                await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: false }));
                await capture(name + 'awake');
                await page.click('.settling-toggle');
                await capture(name + 'settling');
                await page.click('.dial-center');
                await capture(name + 'sheet');
                await page.locator('.sleep-time-presets button').nth(3).click();
                await page.waitForSelector('.sleep-time-sheet', { state: 'hidden' });
                await page.click('.sleep-action');
                await page.waitForSelector('.settling-summary');
                await capture(name + 'asleep');
                assert.match(await page.locator('.settling-summary').innerText(), /15 min/);
                if (width === 320) {
                    await page.click('.sleep-action');
                    await page.waitForSelector('.settling-toggle');
                    await page.click('.settling-toggle');
                    await page.reload();
                    await page.waitForSelector('.settling-label');
                    await page.click('.settling-toggle');
                    await page.waitForSelector('.settling-label', { state: 'hidden' });
                }
                await goto('/log/insights', 'sample');
                await page.getByRole('tab').nth(2).click();
                await page.locator('.settling-insights summary').click();
                await page.waitForSelector('.settling-bar');
                await capture(name + 'stats');
                await goto('/settings');
                await capture(name + 'settings');
                if (width === 390) {
                    for (const route of ['/log', '/settings/family', '/settings/notifications', '/settings/notifications/sound', '/settings/appearance', '/settings/plus', '/settings/account', '/settings/about']) {
                        await goto(route);
                        await capture(name + route.slice(1).replaceAll('/', '-'));
                    }
                    for (const view of ['auth', 'onboarding', 'feed', 'sleep', 'newSleep', 'split', 'message']) {
                        await goto('/', 'view=' + view);
                        await capture(name + view);
                    }
                    await goto('/settings/notifications', 'error');
                    await capture(name + 'error');
                    await goto('/log/insights');
                    await page.click('[data-view=rhythmTab]'); await page.waitForSelector('.sleep-rhythm');
                    await capture(name + 'graph');
                    await page.getByRole('tab').nth(2).click();
                    await page.waitForSelector('.settling-insights');
                    await capture(name + 'empty');
                    await page.evaluate(() => localStorage.clear());
                    await goto('/', 'clock=missing');
                    await capture(name + 'missing');
                }
            }
    }
    assert.deepEqual(errors, []);
};
