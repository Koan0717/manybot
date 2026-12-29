"""Discord の Interaction や Bot の代わりに使う、テスト用の最小限の偽物。"""
import types


class FakeResponse:
    def __init__(self):
        self.sent = []
        self.edited = []
        self.modals = []
        self._done = False

    def is_done(self):
        return self._done

    async def send_message(self, content=None, **kwargs):
        if self._done:
            raise RuntimeError("二重に応答した（本物の Discord なら InteractionResponded になる）")
        self._done = True
        self.sent.append((content, kwargs))

    async def defer(self, **kwargs):
        if self._done:
            raise RuntimeError("二重に応答した（本物の Discord なら InteractionResponded になる）")
        self._done = True

    async def edit_message(self, **kwargs):
        if self._done:
            raise RuntimeError("二重に応答した（本物の Discord なら InteractionResponded になる）")
        self._done = True
        self.edited.append(kwargs)

    async def send_modal(self, modal):
        if self._done:
            raise RuntimeError("二重に応答した（本物の Discord なら InteractionResponded になる）")
        self._done = True
        self.modals.append(modal)


class FakeFollowup:
    def __init__(self):
        self.sent = []
        self.edited = []

    async def send(self, content=None, **kwargs):
        self.sent.append((content, kwargs))

    async def edit_message(self, message_id=None, **kwargs):
        self.edited.append(kwargs)


class FakeTree:
    def __init__(self):
        self.commands = {}

    def add_command(self, cmd):
        self.commands[cmd.name] = cmd

    def remove_command(self, name):
        self.commands.pop(name, None)


class FakeBot:
    def __init__(self, settings=None):
        self.bot_settings = settings or {}
        self.views = []
        self.dynamic_items = []
        self.tree = FakeTree()

    def add_view(self, view, **kwargs):
        self.views.append(view)

    def add_dynamic_items(self, *items):
        self.dynamic_items.extend(items)

    def remove_dynamic_items(self, *items):
        self.dynamic_items = [i for i in self.dynamic_items if i not in items]


def fake_interaction(bot, guild_id, user_id=1):
    user = types.SimpleNamespace(id=user_id, mention=f"<@{user_id}>", display_name=f"user{user_id}")
    return types.SimpleNamespace(
        client=bot,
        guild=types.SimpleNamespace(id=guild_id),
        user=user,
        response=FakeResponse(),
        followup=FakeFollowup(),
    )


def all_messages(interaction):
    """応答とフォローアップで送った文字列を順に返す。"""
    return [c for c, _ in interaction.response.sent] + [c for c, _ in interaction.followup.sent]


class FakeRole:
    def __init__(self, id, name="role"):
        self.id = id
        self.name = name


def fake_member(guild_id, role_ids=(), role_names=(), admin=False, user_id=1, display_name="ユーザー"):
    roles = [FakeRole(r) for r in role_ids] + [FakeRole(10_000 + i, n) for i, n in enumerate(role_names)]
    return types.SimpleNamespace(
        id=user_id, display_name=display_name, mention=f"<@{user_id}>", roles=roles,
        guild=types.SimpleNamespace(id=guild_id),
        guild_permissions=types.SimpleNamespace(administrator=admin),
    )


class FakeChannel:
    def __init__(self, id=1):
        self.id = id
        self.sent = []

    async def send(self, content=None, **kwargs):
        self.sent.append((content, kwargs))
        return types.SimpleNamespace(id=len(self.sent), delete=_noop)

    async def fetch_message(self, message_id):
        return types.SimpleNamespace(id=message_id, delete=_noop)


async def _noop(*a, **k):
    return None
