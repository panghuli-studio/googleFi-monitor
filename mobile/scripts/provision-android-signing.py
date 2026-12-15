import base64
import os
from pathlib import Path
import secrets
import subprocess

root = Path(__file__).resolve().parents[2]
directory = root / '.scratch/android-signing'
directory.mkdir(parents=True, exist_ok=True, mode=0o700)
os.chmod(directory, 0o700)
keystore = directory / 'upload.p12'
password = directory / 'password'
if not keystore.exists():
    if password.exists():
        raise SystemExit('Incomplete signing state; inspect it before provisioning')
    password.write_text(secrets.token_urlsafe(48))
    os.chmod(password, 0o600)
    subprocess.run(['keytool', '-genkeypair', '-keystore', str(keystore), '-storetype', 'PKCS12', '-alias', 'upload', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000', '-dname', 'CN=Fi Usage Monitor upload', '-storepass:file', str(password)], check=True)
    os.chmod(keystore, 0o600)
if not password.exists():
    raise SystemExit('Upload key exists without its password file')
subprocess.run(['keytool', '-list', '-keystore', str(keystore), '-storepass:file', str(password), '-alias', 'upload'], check=True, stdout=subprocess.DEVNULL)
for name, value in {'ANDROID_UPLOAD_KEYSTORE_BASE64': base64.b64encode(keystore.read_bytes()), 'ANDROID_KEYSTORE_PASSWORD': password.read_bytes()}.items():
    subprocess.run(['gh', 'secret', 'set', name, '--repo', 'panghuli-studio/googleFi-monitor'], input=value, check=True)
subprocess.run(['keytool', '-exportcert', '-rfc', '-keystore', str(keystore), '-storepass:file', str(password), '-alias', 'upload', '-file', str(directory / 'upload-certificate.pem')], check=True)
print('Upload identity provisioned to encrypted repository secrets; private backup retained under .scratch/android-signing')
