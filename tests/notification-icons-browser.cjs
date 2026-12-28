/* Synthetic browser checks: no real subscriptions, permissions or notifications.
   node tests/notification-icons-browser.cjs <installed playwright module path> */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const playwright = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..'), base = 'http://127.0.0.1:5207';
const output = path.join(os.tmpdir(), 'sleepy-notification-icons');
fs.mkdirSync(output, { recursive: true });
const log = fs.openSync(path.join(output, 'vite.log'), 'w');
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5207', '--strictPort'], { cwd: root, windowsHide: true, stdio: ['ignore', log, log] });
const fixture = `import React from '/node_modules/.vite/deps/react.js';
import DOM from '/node_modules/.vite/deps/react-dom_client.js';
import Devices from '/src/components/NotificationDevices.tsx';
import Splash from '/src/components/SplashScreen.tsx';
import NotificationSettings from '/src/components/NotificationSettings.tsx';
import SleepEvents from '/src/components/SleepEventNotificationSettings.tsx';
import LiveActivitySettings from '/src/components/LiveActivitySettings.tsx';
import FamilyMessage from '/src/components/FamilyMessageModal.tsx';
import {useAppStore} from '/src/stores/appStore.ts';
import '/src/index.css';import '/src/App.css';import '/src/mobile.css';import '/src/styles/default-theme.css';import '/src/pages/Settings.css';
const p=new URLSearchParams(location.search),theme=p.get('theme')||'dark';
document.documentElement.dataset.theme=theme;document.documentElement.dataset.appearance=theme;document.documentElement.dataset.visualTheme='default';
useAppStore.setState({language:p.get('lang')||'en',theme,currentBabyId:'synthetic-baby'});
const h=React.createElement,view=p.get('view');
const content=view==='lab'?h(Devices,{tester:p.has('tester'),account:'fixture'}):view==='splash'?h(Splash,{duration:1200}):view==='family'?h(FamilyMessage,{babyId:'synthetic-baby',babyName:'Synthetic Baby',onClose:()=>{}}):
h('main',{className:'settings-page'},h(NotificationSettings,{userId:'synthetic-user',babyId:'synthetic-baby',bbyid:'Hamar'},h(SleepEvents,{babyId:'synthetic-baby',babyName:'Synthetic Baby'})),h(LiveActivitySettings));
DOM.createRoot(document.getElementById('root')).render(content);`;
const html = '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><script type="module">import RefreshRuntime from "/@react-refresh";RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;</script></head><body><div id="root"></div><script type="module" src="/__icons-fixture.js"></script></body></html>';
function stub(name) {
  if (name.endsWith('/lib/supabase.ts')) return `export const supabase={from:()=>({select(){return this},eq(){return this},upsert(v){this.value=v;return this},single:async function(){return {data:this.value}},maybeSingle:async()=>({data:null})}),functions:{invoke:async (_, {body})=>({data:body.check?{authorized:true}:{...body,title:'Sleepy',language:'no',body:'Fixture',result:'authorized',timestamp:new Date().toISOString()}})}};`;
  if (name.endsWith('/AuthProvider.tsx')) return `export const useAuth=()=>({user:{id:'synthetic-user'}});`;
  if (name.endsWith('/pushService.ts')) return `export const hasPushSubscription=async()=>true,attributePushSubscription=async()=>{},enablePushNotifications=async()=>{},disablePushNotifications=async()=>{};`;
  if (name.endsWith('/nativePushService.ts')) return `export const nativePushInstallationProof=()=>({}),isNativeIOS=()=>true,nativePushState=()=> 'denied',subscribeNativePush=()=>()=>{};`;
  if (name.endsWith('/notificationSettingsService.ts')) return `export const getNotificationSettings=async()=>({feeding_reminder_enabled:true,feeding_reminder_minutes:180}),getSleepEventNotificationSettings=async()=>({notify_sleep_started:true,notify_sleep_ended:true}),updateSleepEventNotificationSettings=async()=>{};`;
  if (name.endsWith('/liveActivityService.ts')) return `export const setSleepLiveActivitiesEnabled=async()=>{throw Error('Synthetic preference error');};`;
  if (name.endsWith('/familyMessageService.ts')) return `export async function sendFamilyMessage(){const result=new URLSearchParams(location.search).get('result');if(result==='error')throw Error('Synthetic delivery error');return {sent:result==='empty'?0:1};}`;
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
(async () => {
  let checks = 0;
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(base)).ok) break; } catch { /* cold server */ } await sleep(100); }
    for (const engine of ['chromium', 'webkit']) {
      const browser = await playwright[engine].launch({ headless: true });
      try {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
        const errors = [];
        const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
        await page.route('**/*', async route => {
          const url = new URL(route.request().url());
          if (url.origin !== base) return route.abort(); // No external requests, even accidentally.
          if (url.pathname === '/__icons-fixture.html') return route.fulfill({ contentType: 'text/html', body: html });
          if (url.pathname === '/__icons-fixture.js') return route.fulfill({ contentType: 'text/javascript', body: fixture });
          const body = stub(url.pathname);
          return body ? route.fulfill({ contentType: 'text/javascript', body }) : route.continue();
        });
        const visit = params => page.goto(base + '/__icons-fixture.html?' + params);
        for (const lang of ['no', 'en', 'da', 'sv', 'fi', 'de', 'es', 'fr', 'it', 'pl']) for (const theme of ['light', 'dark']) {
          await page.setViewportSize({ width: theme === 'light' ? 320 : 390, height: 844 });
          await visit(`lang=${lang}&theme=${theme}`);
          await page.waitForSelector('.notification-settings__card', { timeout: 10000 }).catch(error => { throw Error(error.message + '; component errors: ' + JSON.stringify(errors)); });
          if (['no','en'].includes(lang)) {
            const preview = page.getByRole('checkbox', {name: /Vis hendelser|Show events/});
            await preview.check({timeout:5000});
            assert.ok(await preview.isChecked());
            await preview.uncheck();
          }
          assert.ok(await page.locator('.notification-feature-icon').count() >= 5);
          assert.equal(await page.locator('.notification-feature-icon:not([aria-hidden="true"])').count(), 0);
          assert.equal(await page.locator('.notification-feature-icon:not([focusable="false"])').count(), 0);
          assert.ok(await page.getByRole('switch', { name: await page.locator('#live-activity-label').innerText() }).count() === 1);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${engine}/${lang}/${theme}: overflow`);
          if (lang === 'en') await page.screenshot({ path: path.join(output, `${engine}-notifications-${theme}.png`), fullPage: true });
          checks++;
        }
        await page.getByRole('switch').click(); await page.waitForSelector('[role="alert"] .notification-feature-icon'); checks++;
        for (const result of ['sent', 'empty', 'error']) {
          await visit(`lang=en&theme=dark&view=family&result=${result}`);
          await page.locator('.family-message-modal .primary-button').click();
          await page.waitForSelector(`.family-message-modal [role="${result === 'error' ? 'alert' : 'status'}"] .notification-feature-icon`);
          assert.ok((await page.locator('.family-message-modal').textContent()).includes('Synthetic Baby'));
          await page.screenshot({ path: path.join(output, `${engine}-family-${result}.png`) }); checks++;
        }
        await visit('lang=en&view=splash'); await page.waitForSelector('.splash-app-icon');
        const image = await page.locator('.splash-app-icon').evaluate(async img => { await img.decode(); return { width: img.naturalWidth, height: img.naturalHeight, alt: img.alt, hidden: img.getAttribute('aria-hidden') }; });
        assert.deepEqual(image, { width: 192, height: 192, alt: '', hidden: 'true' });
        await page.screenshot({ path: path.join(output, `${engine}-splash.png`) }); checks++;
        await visit("view=lab&lang=no");
        await page.waitForFunction(()=>document.documentElement.dataset.theme==="dark");
        assert.equal(await page.getByText("Open notification lab").count(),0); checks++;
        await visit("view=lab&lang=no&tester");
        await page.getByText("Open notification lab").click({timeout:5000});
        for(const type of ["activity","island","wake-error"]) {
          await page.getByText(type+" preview",{exact:true}).click({timeout:5000});
          await page.getByRole("status").getByText("Copy preview only",{exact:false}).waitFor({timeout:5000});
          const text=await page.getByRole("status").innerText();
          assert.ok(text.includes(type) && !text.includes("Fixture"));
          checks++;
        }
        await page.goto(base + '/favicon.svg'); assert.equal((await page.locator('svg image').getAttribute('href')).startsWith('data:image/png;base64,'), true); checks++;
        assert.deepEqual(errors, [], 'no component exceptions');
        await context.close();
      } finally { await browser.close(); }
      console.log(engine + ': synthetic notification layouts, accessibility and branding PASS');
    }
    console.log('Browser checks:', checks, '; screenshots:', output);
  } finally { server.kill(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
