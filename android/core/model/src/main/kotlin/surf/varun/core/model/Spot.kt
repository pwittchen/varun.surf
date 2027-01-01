package surf.varun.core.model

/**
 * A kite spot as the app sees it. Built from the backend's `Spot` JSON; fields the
 * list endpoint strips (hourly forecast, live history) are empty there.
 */
data class Spot(
    val wgId: Int,
    val name: String,
    val country: String,
    val links: SpotLinks = SpotLinks(),
    val coordinates: Coordinates? = null,
    val photoUrl: String? = null,
    val live: LiveConditions? = null,
    val liveHistory: List<LiveConditions> = emptyList(),
    val daily: List<ForecastEntry> = emptyList(),
    val hourly: List<ForecastEntry> = emptyList(),
    /** The valid AI analyses by language code; each language is generated on its own. */
    val aiAnalyses: Map<String, AiAnalysis> = emptyMap(),
    val info: SpotInfo? = null,
    val infoPl: SpotInfo? = null,
    val sponsors: List<Sponsor> = emptyList(),
    val availableModels: List<ForecastModelOption> = emptyList(),
    val lastUpdated: String? = null,
    /** The spot's name in its web address (`varun.surf/spot/{slug}`); null in a copy cached before there was one. */
    val slug: String? = null,
) {
    val hasLiveStation: Boolean get() = live != null
    val hasWaveData: Boolean get() = daily.any { it.wave != null } || hourly.any { it.wave != null }
}

/** External links; null means the spot has none (the server sends "" or null). */
data class SpotLinks(
    val windguru: String? = null,
    val windfinder: String? = null,
    val icm: String? = null,
    val webcam: String? = null,
    val location: String? = null,
)
