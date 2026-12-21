// Materialize only in a disposable export or on the isolated GitHub runner.
import { readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const prod = 'no.strandeconsulting.sleepy'
export const test = prod + '.test'
export const group = 'group.' + test

export function configureTest(root) {
  const file = name => resolve(root, name)
  if (existsSync(file('.git')) && !(process.env.GITHUB_ACTIONS === 'true' &&
      process.env.GITHUB_REF === 'refs/heads/feat/restore-premium-analysis' &&
      resolve(process.env.GITHUB_WORKSPACE) === resolve(root))) throw Error('Use a clean git archive, never the production checkout.')
  const cap = JSON.parse(readFileSync(file('capacitor.config.json')))
  if (cap.appId !== prod || cap.server || cap.webDir !== 'dist-ios') throw Error('Unexpected Capacitor baseline')
  function edit(path, from, to, count) {
    const text = readFileSync(file(path),'utf8')
    if (text.split(from).length !== count + 1) throw Error('Unexpected baseline: '+path)
    writeFileSync(file(path),text.split(from).join(to))
  }
  const project='ios/App/App.xcodeproj/project.pbxproj'
  edit(project,'PRODUCT_BUNDLE_IDENTIFIER = '+prod, 'PRODUCT_BUNDLE_IDENTIFIER = '+test,4)
  edit(project,'INFOPLIST_FILE = SleepyWidgets/Info.plist;', 'INFOPLIST_FILE = SleepyWidgets/Info.plist;\n\t\t\t\tCODE_SIGN_ENTITLEMENTS = SleepyWidgets/Test.entitlements;',2)
  for (const target of ['App','SleepyWidgets']) {
    edit('ios/App/'+target+'/Info.plist','<string>Sleepy</string>','<string>Sleepy TEST</string>',1)
  }
  edit('ios/App/App/Info.plist',prod+'.liveactivity',test+'.liveactivity',1)
  edit('ios/App/App/Info.plist','<string>sleepy</string>','<string>sleepy-test</string>',1)
  edit('ios/App/SleepyWidgets/SleepLiveActivityWidget.swift','sleepy://','sleepy-test://',2)
  const shared = '<key>com.apple.security.application-groups</key><array><string>'+group+'</string></array>'
  edit('ios/App/App/App.entitlements','</dict>',shared+'\n<key>keychain-access-groups</key><array><string>$(AppIdentifierPrefix)'+test+'</string></array>\n</dict>',1)
  writeFileSync(file('ios/App/SleepyWidgets/Test.entitlements'),
    '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>'+shared+'</dict></plist>\n')
  copyFileSync(file('ios/TestConfig/Icon1024.png'),file('ios/App/App/Assets.xcassets/SleepyFoxPrimary.appiconset/SleepyFoxPrimary.png'))
  writeFileSync(file('capacitor.config.json'), JSON.stringify({...cap,appId:test,appName:'Sleepy TEST',webDir:'dist-ios-test'},null,2))
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) configureTest(process.cwd())
