"""Relay's single-organization room policy. No message content is logged."""
from synapse.module_api.errors import SynapseError

ALGORITHM = 'm.megolm.v1.aes-sha2'

class RelayPolicy:
    def __init__(self, config, api):
        self.server_name = config['server_name']
        self.api = api
        self.relay_url = config.get('relay_url')
        self.secret = config.get('secret')
        api.register_password_auth_provider_callbacks(get_username_for_registration=self.registration)
        api.register_third_party_rules_callbacks(
            on_create_room=self.on_create_room,
            check_event_allowed=self.check_event_allowed,
            check_threepid_can_be_invited=self.deny_threepid,
        )

    async def registration(self, uia_results, params):
        token = uia_results.get('m.login.registration_token')
        if not isinstance(token, str) or not self.relay_url or not self.secret:
            raise SynapseError(403, 'A valid organization invitation is required')
        try:
            result = await self.api.http_client.post_json_get_json(
                self.relay_url + '/internal/registration/allowed',
                {'secret': self.secret, 'token': token},
            )
        except Exception:
            raise SynapseError(403, 'Invitation policy is unavailable') from None
        if result.get('allowed') is not True:
            raise SynapseError(403, 'Invitation is no longer valid')
        return None

    def local(self, user):
        return isinstance(user, str) and user.startswith('@') and user.split(':', 1)[-1] == self.server_name

    async def deny_threepid(self, *args):
        return False

    async def on_create_room(self, requester, request_content, is_requester_admin):
        if not self.local(requester.user.to_string()):
            raise SynapseError(403, 'Only local employees may create rooms')
        if request_content.get('invite_3pid') or any(not self.local(u) for u in request_content.get('invite', [])):
            raise SynapseError(403, 'External invitations are disabled')
        creation = request_content.setdefault('creation_content', {})
        creation['m.federate'] = False
        initial = request_content.setdefault('initial_state', [])
        initial[:] = [s for s in initial if s.get('type') not in ('m.room.encryption', 'm.room.history_visibility', 'm.room.guest_access')]
        initial.extend([
            {'type': 'm.room.history_visibility', 'state_key': '', 'content': {'history_visibility': 'joined'}},
            {'type': 'm.room.guest_access', 'state_key': '', 'content': {'guest_access': 'forbidden'}},
        ])
        if creation.get('type') != 'm.space':
            initial.append({'type': 'm.room.encryption', 'state_key': '', 'content': {'algorithm': ALGORITHM}})

    async def check_event_allowed(self, event, state_events):
        if not self.local(event.sender):
            return False, None
        kind, content = event.type, event.content
        create = state_events.get(('m.room.create', ''))
        space = bool(create and create.content.get('type') == 'm.space')
        if kind == 'm.room.member' and not self.local(event.state_key):
            return False, None
        if kind == 'm.room.encryption':
            return content.get('algorithm') == ALGORITHM, None
        if kind == 'm.room.history_visibility':
            return content.get('history_visibility') == 'joined', None
        if kind == 'm.room.guest_access':
            return content.get('guest_access') == 'forbidden', None
        if kind == 'm.room.create':
            return content.get('m.federate') is False, None
        if not event.is_state():
            if kind == 'm.room.redaction':
                return True, None
            if space:
                return False, None
            encrypted = state_events.get(('m.room.encryption', ''))
            if not encrypted or encrypted.content.get('algorithm') != ALGORITHM:
                return False, None
            return kind in ('m.room.encrypted', 'm.reaction'), None
        return True, None
