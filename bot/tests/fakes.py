"""Discord の Interaction や Bot の代わりに使う、テスト用の最小限の偽物。"""
import types


class FakeResponse:
    def __init__(self):
        self.sent = []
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


class FakeFollowup:
    def __init__(self):
        self.sent = []

    async def send(self, content=None, **kwargs):
        self.sent.append((content, kwargs))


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
        self.tree = FakeTree()

    def add_view(self, view, **kwargs):
        self.views.append(view)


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
