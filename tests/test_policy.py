import importlib.util
import sys
import types
import unittest
from types import SimpleNamespace

# Test the callback contract without installing or starting Synapse.
class SynapseError(Exception):
    pass
errors = types.ModuleType('synapse.module_api.errors')
errors.SynapseError = SynapseError
sys.modules['synapse.module_api.errors'] = errors
spec = importlib.util.spec_from_file_location('relay_policy', 'synapse/relay_policy.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class Api:
    def register_third_party_rules_callbacks(self, **kw): self.callbacks = kw
    def register_password_auth_provider_callbacks(self, **kw): self.auth = kw

def event(kind, content=None, state_key=None, sender='@a:relay.test'):
    return SimpleNamespace(type=kind, content=content or {}, state_key=state_key, sender=sender, is_state=lambda: state_key is not None)

class PolicyTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.api = Api()
        self.policy = module.RelayPolicy({'server_name': 'relay.test'}, self.api)
        self.state = {('m.room.encryption', ''): event('m.room.encryption', {'algorithm': module.ALGORITHM}, '')}

    async def test_room_creation_overrides_insecure_client_defaults(self):
        request = {'creation_content': {'m.federate': True}, 'initial_state': [{'type': 'm.room.encryption', 'content': {'algorithm': 'bad'}}]}
        await self.policy.on_create_room(SimpleNamespace(user=SimpleNamespace(to_string=lambda:'@a:relay.test')), request, True)
        self.assertFalse(request['creation_content']['m.federate'])
        state = {e['type']: e['content'] for e in request['initial_state']}
        self.assertEqual(state['m.room.encryption']['algorithm'], module.ALGORITHM)
        self.assertEqual(state['m.room.history_visibility']['history_visibility'], 'joined')

    async def test_plaintext_and_unknown_timeline_types_are_denied(self):
        for kind in ['m.room.message', 'm.sticker', 'custom.plaintext']:
            self.assertFalse((await self.policy.check_event_allowed(event(kind, {'body': 'secret'}), self.state))[0])
        self.assertTrue((await self.policy.check_event_allowed(event('m.room.encrypted'), self.state))[0])
        self.assertFalse((await self.policy.check_event_allowed(event('m.room.encrypted'), {}))[0])

    async def test_external_membership_and_sender_are_denied(self):
        self.assertFalse((await self.policy.check_event_allowed(event('m.room.member', {'membership':'invite'}, '@e:remote'), self.state))[0])
        self.assertFalse((await self.policy.check_event_allowed(event('m.room.encrypted', sender='@e:remote'), self.state))[0])
        self.assertFalse(await self.policy.deny_threepid())

    async def test_downgrade_and_history_exposure_are_denied(self):
        for kind, content in [('m.room.encryption', {'algorithm':'bad'}), ('m.room.history_visibility', {'history_visibility':'world_readable'}), ('m.room.guest_access', {'guest_access':'can_join'})]:
            self.assertFalse((await self.policy.check_event_allowed(event(kind,content,''), self.state))[0])

    async def test_spaces_are_metadata_only(self):
        state = {('m.room.create',''): event('m.room.create', {'type':'m.space'}, '')}
        self.assertFalse((await self.policy.check_event_allowed(event('m.room.message'), state))[0])
        self.assertFalse((await self.policy.check_event_allowed(event('m.room.encrypted'), state))[0])
        self.assertTrue((await self.policy.check_event_allowed(event('m.space.child', {}, '!r:relay.test'), state))[0])

    async def test_registration_fails_closed_without_policy_or_native_token(self):
        for auth in [{}, {'m.login.registration_token':'token'}]:
            with self.assertRaises(SynapseError): await self.policy.registration(auth,{})

    async def test_final_registration_rechecks_revocation(self):
        async def post(*args): return {'allowed':False}
        self.policy.relay_url='http://relay:3000'
        self.policy.secret='secret'
        self.api.http_client=SimpleNamespace(post_json_get_json=post)
        with self.assertRaises(SynapseError): await self.policy.registration({'m.login.registration_token':'token'}, {})
