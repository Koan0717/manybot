"""入界手続き（面接官による入界許可と、自己申告型の入界パネル）。

入界パネル（自己申告型）: 入界待機者が自分で「名前・よみかた」を入力し、文字の種類と被りに問題がなければ
その場でロールの付け替えと初期発行まで行う。ダッシュボードの面接官設定で ON/OFF できる。
入界した人の名前・よみかたは interview_entries に残し、よみかたの被りと出戻りの判定に使う。

役割ごとにファイルを分けている。bot.py からは今までどおり "cogs.interview" として読み込む。
ここから全部の名前を公開しているので、`from cogs.interview import post_interview_entry_panel` もそのまま使える。
"""
from discord.ext import commands

from helpers import NEW_MEMBER_ROLE_NAME, PENDING_MEMBER_ROLE_NAME  # noqa: F401  以前はここから参照できた

from .entries import (  # noqa: F401
    _ensured_pools,
    ensure_interview_schema,
    get_entries,
    has_entry,
    save_entry,
)
from .names import (  # noqa: F401
    NAME_PATTERN,
    READING_PATTERN,
    NAME_RULE_TEXT,
    normalize_name,
    _name_key,
    _to_int,
    _id_list,
    is_self_apply_enabled,
    find_name_conflict,
)
from .intro import (  # noqa: F401
    _intro_embeds,
    repost_self_intro,
)
from .procedure import (  # noqa: F401
    _entry_locks,
    complete_entry,
    _entry_remove_roles,
    _role_preflight_error,
    SELF_APPLY_DISABLED_TEXT,
)
from .panel import (  # noqa: F401
    InterviewEntryModal,
    InterviewPanelView,
    post_interview_entry_panel,
)
from .interviewer import (  # noqa: F401
    InterviewerGroup,
)


class Interview(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    async def cog_load(self):
        self.bot.add_view(InterviewPanelView())
        self.bot.tree.add_command(InterviewerGroup(self.bot))

    async def cog_unload(self):
        self.bot.tree.remove_command("面接官")


async def setup(bot):
    await bot.add_cog(Interview(bot))
