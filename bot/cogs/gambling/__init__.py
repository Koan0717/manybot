"""カジノ機能（チンチロ・コイントス・スロット・ブラックジャック・ルーレット・競馬・High & Low）。

ゲームごとにファイルを分けている。bot.py からは今までどおり "cogs.gambling" として読み込む。
ここから全ゲームの名前を公開しているので、`from cogs.gambling import ChinchiroView` のような使い方もそのままできる。
"""
from discord.ext import commands

from . import common
from .common import (  # noqa: F401
    show_user_game_stats,
)
from .chinchiro import (  # noqa: F401
    ChinchiroBetModal,
    ChinchiroGameView,
    ChinchiroView,
)
from .coinflip import (  # noqa: F401
    CoinflipBetModal,
    CoinflipGameView,
    CoinflipView,
)
from .slot import (  # noqa: F401
    SlotBetModal,
    SlotView,
)
from .blackjack import (  # noqa: F401
    BlackjackBetModal,
    BlackjackGameView,
    BlackjackView,
)
from .roulette import (  # noqa: F401
    RouletteBetModal,
    RouletteBetTypeView,
    RouletteTypeSelect,
    RouletteNumberModal,
    run_roulette_game,
    RouletteView,
)
from .horse_racing import (  # noqa: F401
    HORSE_DATA,
    active_horse_racers,
    render_horse_track,
    HorseRacingBetModal,
    HorseRacingSelect,
    HorseRacingBetTypeView,
    execute_horse_race,
    HorseRacingView,
)
from .highlow import (  # noqa: F401
    HL_RANKS,
    HL_SUITS,
    highlow_settings,
    highlow_rates,
    parse_highlow_table,
    highlow_total_mul,
    highlow_next_card,
    hl_card_text,
    HighLowBetModal,
    HighLowGameView,
    HighLowView,
)
from .rates import (  # noqa: F401
    calculate_gamble_win_rates,
    get_win_rate_str,
    save_auto_expectation_rates,
)
from .settings_ui import (  # noqa: F401
    GambleSettingsView,
    GambleGameSelect,
    GambleToggleStatsButton,
    GambleGameSettingsView,
    GambleExpectationButton,
    GambleRateSelect,
    GambleMultiplierSelect,
    GambleCommonSelect,
    GambleAutoExpectationModal,
    GambleDetailSettingsModal,
    GambleSubSettingsBackButton,
    GambleSettingsBackButton,
)
from .panel_setup import GamblePanelSetupButton  # noqa: F401
from .employee import (  # noqa: F401
    GambleLimitResetView,
    GambleEmployeePanelView,
    GambleEmployeeGroup,
)


class Gambling(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        common._bot_instance = bot

    async def cog_load(self):
        self.bot.add_view(ChinchiroView())
        self.bot.add_view(CoinflipView())
        self.bot.add_view(SlotView())
        self.bot.add_view(BlackjackView())
        self.bot.add_view(RouletteView())
        self.bot.add_view(HorseRacingView())
        self.bot.add_view(HighLowView())
        self.bot.tree.add_command(GambleEmployeeGroup(self.bot))

    async def cog_unload(self):
        self.bot.tree.remove_command("賭博従業員")


async def setup(bot):
    await bot.add_cog(Gambling(bot))
