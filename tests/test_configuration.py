import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

class ConfigurationTests(unittest.TestCase):
    def test_fresh_config_private_secrets_and_no_overwrite(self):
        script = Path('scripts/configure.py').resolve()
        with tempfile.TemporaryDirectory() as directory:
            result = subprocess.run(['python3',str(script),'relay.example.test'],cwd=directory,capture_output=True)
            self.assertEqual(result.returncode,0,result.stderr)
            root=Path(directory)
            config=json.loads((root/'deploy/generated/homeserver.yaml').read_text())
            self.assertTrue(config['registration_requires_token'])
            self.assertFalse(config['allow_public_rooms_without_auth'])
            self.assertFalse(config['url_preview_enabled'])
            self.assertEqual(config['listeners'][0]['resources'][0]['names'],['client'])
            self.assertEqual(config['federation_domain_whitelist'],[])
            self.assertFalse(config['report_stats'])
            self.assertEqual(os.stat(root/'deploy/.env').st_mode & 0o777,0o600)
            self.assertEqual(os.stat(root/'deploy/generated').st_mode & 0o777,0o700)
            before=(root/'deploy/.env').read_bytes()
            repeat=subprocess.run(['python3',str(script),'relay.example.test'],cwd=directory,capture_output=True)
            self.assertNotEqual(repeat.returncode,0)
            self.assertEqual((root/'deploy/.env').read_bytes(),before)

    def test_hostname_cannot_inject_configuration(self):
        script=Path('scripts/configure.py').resolve()
        with tempfile.TemporaryDirectory() as directory:
            for name in ['example.com/path', 'example.com\npassword: value', '-bad.example']:
                result=subprocess.run(['python3',str(script),name],cwd=directory,capture_output=True)
                self.assertNotEqual(result.returncode,0)
                self.assertFalse((Path(directory)/'deploy/generated').exists())
