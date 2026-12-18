"""Verify the actual signed products as well as both provisioning profiles."""
import datetime
import pathlib
import plistlib
import subprocess
import sys

app, widget = map(pathlib.Path, sys.argv[1:3])
bundle = sys.argv[3]
prod = 'no.strandeconsulting.sleepy'
if bundle not in (prod, prod + '.test'):
    sys.exit('Unknown release bundle')
test = bundle != prod
groups = ['group.' + bundle] if test else []
team = None
for path, identifier in ((app, bundle), (widget, bundle + '.widgets')):
    profile = plistlib.loads(subprocess.check_output(
        ['security', 'cms', '-D', '-i', str(path / 'embedded.mobileprovision')]))
    signed = plistlib.loads(subprocess.check_output(
        ['codesign', '-d', '--entitlements', ':-', str(path)]))
    info = plistlib.loads((path / 'Info.plist').read_bytes())
    team = team or profile['TeamIdentifier'][0]
    if (profile['TeamIdentifier'] != [team] or profile.get('ProvisionedDevices')
            or profile.get('ProvisionsAllDevices') or profile['ExpirationDate'] <= datetime.datetime.utcnow()):
        sys.exit('Expected current App Store profiles from one team')
    if info['CFBundleIdentifier'] != identifier or info['CFBundleDisplayName'] != ('Sleepy TEST' if test else 'Sleepy'):
        sys.exit('Product identity mismatch')
    for ent in (profile['Entitlements'], signed):
        if (ent.get('get-task-allow') or ent.get('application-identifier') != team + '.' + identifier
                or ent.get('com.apple.developer.team-identifier') != team):
            sys.exit('Signature or distribution entitlement mismatch')
        if path == app and ent.get('aps-environment') != 'production':
            sys.exit('Expected distribution APNs entitlement')
        if test and groups[0] not in ent.get('com.apple.security.application-groups', []):
            sys.exit('Missing isolated App Group')
    if signed.get('com.apple.security.application-groups', []) != groups:
        sys.exit('Unexpected shared container')
    keys = signed.get('keychain-access-groups', [])
    if any(k != team + '.' + identifier for k in keys) or (test and path == app and not keys):
        sys.exit('Unexpected Keychain access')
    if path == app and info['CFBundleURLTypes'][0]['CFBundleURLSchemes'] != ['sleepy-test' if test else 'sleepy']:
        sys.exit('Unsafe deep link')
    print('Verified distribution identity:', identifier)
