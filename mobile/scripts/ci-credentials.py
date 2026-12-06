import base64
import os
from pathlib import Path
import shutil
import sys


def restore():
    directory = Path(os.environ['RUNNER_TEMP']) / 'fi-ios-credentials'
    directory.mkdir(mode=0o700)
    fields = {
        'ASC_API_KEY_BASE64': ('api.p8', 'ASC_API_KEY_PATH'),
    }
    if os.environ['RELEASE_STAGE'] in ('testflight', 'full'):
        fields.update({
            'IOS_CERTIFICATE_BASE64': ('distribution.p12', 'IOS_CERTIFICATE_PATH'),
            'IOS_PROFILE_BASE64': ('store.mobileprovision', 'IOS_PROFILE_PATH'),
        })
        if not os.environ.get('IOS_CERTIFICATE_PASSWORD'):
            raise ValueError('Missing IOS_CERTIFICATE_PASSWORD')
    for key in ['ASC_API_KEY_ID', 'ASC_API_ISSUER_ID', 'DEVELOPMENT_TEAM']:
        if not os.environ.get(key):
            raise ValueError('Missing ' + key)
    exports = []
    for secret, (filename, variable) in fields.items():
        data = base64.b64decode(os.environ[secret], validate=True)
        if not data:
            raise ValueError('Empty ' + secret)
        path = directory / filename
        with path.open('xb') as output:
            path.chmod(0o600)
            output.write(data)
        exports.append(f'{variable}={path}\n')
    with Path(os.environ['GITHUB_ENV']).open('a') as output:
        output.writelines(exports)


def cleanup():
    directory = Path(os.environ['RUNNER_TEMP']) / 'fi-ios-credentials'
    shutil.rmtree(directory, ignore_errors=True)


if __name__ == '__main__':
    {'restore': restore, 'cleanup': cleanup}[sys.argv[1]]()
