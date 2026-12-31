package surf.varun.feature.spot

import androidx.compose.runtime.Immutable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.assisted.Assisted
import dagger.assisted.AssistedFactory
import dagger.assisted.AssistedInject
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import surf.varun.core.data.repository.AlertsRepository
import surf.varun.core.data.repository.FavouritesRepository
import surf.varun.core.data.repository.OnDemandRepository
import surf.varun.core.data.repository.OnDemandState
import surf.varun.core.data.repository.RecentsRepository
import surf.varun.core.data.repository.SettingsRepository
import surf.varun.core.data.repository.SpotsRepository
import surf.varun.core.data.util.ConnectivityMonitor
import surf.varun.core.data.util.DataError
import surf.varun.core.data.util.SyncStatus
import surf.varun.core.domain.BestWind
import surf.varun.core.domain.Conditions
import surf.varun.core.domain.ForecastDays
import surf.varun.core.model.AppLanguage
import surf.varun.core.model.CalculatorInputs
import surf.varun.core.model.Direction
import surf.varun.core.model.ForecastModelOption
import surf.varun.core.model.Spot
import surf.varun.core.model.SpotInfo
import surf.varun.core.model.UserSettings
import surf.varun.core.navigation.SpotRoute
import java.time.Clock
import java.time.Duration
import java.time.LocalDateTime
import java.time.ZonedDateTime

/** Which paid operation the user is being asked to confirm. */
enum class PendingConfirm { AI_ANALYSIS }

@Immutable
data class SpotUiState(
    val wgId: Int,
    val spot: Spot? = null,
    /** The spot's description in the language set with [SpotViewModel.setLanguage], null when only the spot's own are at hand. */
    val translatedInfo: SpotInfo? = null,
    val model: String = ForecastModelOption.DEFAULT_KEY,
    val sync: SyncStatus = SyncStatus(),
    val online: Boolean = true,
    val favourite: Boolean = false,
    val settings: UserSettings = UserSettings(),
    /** Daytime days of the hourly forecast, after the windy-days filter. */
    val days: List<ForecastDays.Day> = emptyList(),
    /** Hourly data exists but the windy-days filter hid every day. */
    val noWindyDays: Boolean = false,
    /** AI analyses being generated, by language code: each language has its own button. */
    val analysisStates: Map<String, OnDemandState> = emptyMap(),
    val pendingConfirm: PendingConfirm? = null,
    val focusTime: LocalDateTime? = null,
    val removedEverywhere: Boolean = false,
    /** The server is still discovering the spot's forecast models: the model list is not final yet. */
    val modelsLoading: Boolean = true,
    /**
     * Directions the spot works in, from its "best wind". Empty when unknown or when fading is
     * switched off in the settings: every direction fits, so nothing fades.
     */
    val bestWind: Set<Direction> = emptySet(),
    /** The calculator's remembered weight and skill, which size the kite for each forecast hour. */
    val calculator: CalculatorInputs = CalculatorInputs(),
) {
    val notFound: Boolean get() = sync.lastError is DataError.NotFound
    val loading: Boolean get() = spot == null && !notFound && sync.lastError == null
    val windyOnly: Boolean get() = settings.filterWindyDays
}

sealed interface SpotEffect {
    data class Message(val text: Int) : SpotEffect
}

@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel(assistedFactory = SpotViewModel.Factory::class)
class SpotViewModel @AssistedInject constructor(
    @Assisted private val route: SpotRoute,
    private val spotsRepository: SpotsRepository,
    private val favouritesRepository: FavouritesRepository,
    private val alertsRepository: AlertsRepository,
    private val recentsRepository: RecentsRepository,
    private val settingsRepository: SettingsRepository,
    private val onDemandRepository: OnDemandRepository,
    connectivity: ConnectivityMonitor,
    private val clock: Clock,
) : ViewModel() {
    @AssistedFactory
    interface Factory {
        fun create(route: SpotRoute): SpotViewModel
    }

    private val wgId = route.wgId
    private val model = MutableStateFlow<String?>(null)
    private val local = MutableStateFlow(LocalState(focusTime = route.focusTime?.let { runCatching { LocalDateTime.parse(it) }.getOrNull() }))

    private val effects = Channel<SpotEffect>(Channel.BUFFERED)
    val effect: Flow<SpotEffect> = effects.receiveAsFlow()

    private data class LocalState(
        val pendingConfirm: PendingConfirm? = null,
        val focusTime: LocalDateTime? = null,
        val removedEverywhere: Boolean = false,
        val modelsLoading: Boolean = true,
    )

    private data class Detail(val spot: Spot?, val sync: SyncStatus, val model: String, val translatedInfo: SpotInfo?)

    private val language = MutableStateFlow(AppLanguage.ENGLISH.code)
    private val translatedInfo = language.flatMapLatest { spotsRepository.observeInfo(wgId, it) }

    private val detail: Flow<Detail> = model.flatMapLatest { key ->
        val k = key ?: ForecastModelOption.DEFAULT_KEY
        combine(spotsRepository.observeSpot(wgId, k), spotsRepository.spotSync(wgId, k), translatedInfo) { spot, sync, info ->
            Detail(spot, sync, k, info)
        }
    }

    val uiState: StateFlow<SpotUiState> = combine(
        detail,
        favouritesRepository.favouriteIds,
        settingsRepository.settings,
        combine(connectivity.isOnline, onDemandRepository.analysisStates(wgId), local) { online, od, l -> Triple(online, od, l) },
        settingsRepository.calculatorInputs,
    ) { d, favourites, settings, (online, od, l), calculator ->
        val days = d.spot?.let { ForecastDays.daytimeDays(it.hourly, settings.filterWindyDays) }.orEmpty()
        SpotUiState(
            wgId = wgId,
            spot = d.spot,
            translatedInfo = d.translatedInfo,
            model = d.model,
            sync = d.sync,
            online = online,
            favourite = wgId in favourites,
            settings = settings,
            days = days,
            noWindyDays = settings.filterWindyDays && days.isEmpty() && d.spot?.hourly?.any(ForecastDays::isDaytime) == true,
            analysisStates = od,
            pendingConfirm = l.pendingConfirm,
            focusTime = l.focusTime,
            removedEverywhere = l.removedEverywhere,
            modelsLoading = l.modelsLoading,
            bestWind = if (!settings.fadeOffDirection) {
                emptySet()
            } else {
                d.spot?.info?.bestWind?.let(BestWind::parse)?.ifEmpty { null } ?: BestWind.parse(d.spot?.infoPl?.bestWind)
            },
            calculator = calculator,
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), SpotUiState(wgId))

    init {
        viewModelScope.launch {
            recentsRepository.spotOpened(wgId)
            val key = settingsRepository.modelFor(wgId)
            model.value = key
            awaitModels(spotsRepository.refreshSpot(wgId, key, maxAge = OPEN_MAX_AGE))
        }
    }

    /**
     * Opening a spot starts the server's model discovery, and until it has finished the spot
     * carries only the default model. Polls until the list grows past it - every spot with
     * discovered models has at least two plus "average", the global ones (GFS, IFS, ICON) cover
     * the whole planet - and gives up on the first failed refresh or after [MODELS_MAX_POLLS],
     * leaving whatever models there are to pick from.
     */
    private suspend fun awaitModels(first: Result<Unit>) {
        try {
            var result = first
            var polls = 0
            while (result.isSuccess && polls < MODELS_MAX_POLLS && !modelsDiscovered()) {
                delay(MODELS_POLL.toMillis())
                result = spotsRepository.refreshSpot(wgId, currentModel(), maxAge = Duration.ZERO)
                polls++
            }
        } finally {
            local.update { it.copy(modelsLoading = false) }
        }
    }

    // A spot that is not there has no models to wait for
    private suspend fun modelsDiscovered(): Boolean {
        val spot = spotsRepository.observeSpot(wgId, currentModel()).first() ?: return true
        return spot.availableModels.size > 1
    }

    private suspend fun currentModel(): String = model.value ?: settingsRepository.modelFor(wgId)

    /**
     * Refresh every 60 s while the screen is visible (spec 6.1). The UI runs this
     * inside `repeatOnLifecycle(STARTED)`, so it stops in the background.
     */
    suspend fun autoRefresh() {
        while (true) {
            delay(AUTO_REFRESH.toMillis())
            spotsRepository.refreshSpot(wgId, currentModel(), maxAge = AUTO_REFRESH.minusSeconds(5))
        }
    }

    /** The language being read, by its backend code: brings the spot's description in it. */
    fun setLanguage(code: String) {
        language.value = code
        viewModelScope.launch { spotsRepository.refreshInfo(wgId, code) }
    }

    /** Pull-to-refresh: always goes to the network. */
    fun refresh() {
        viewModelScope.launch { spotsRepository.refreshSpot(wgId, currentModel()) }
    }

    fun selectModel(key: String) {
        if (key == model.value || local.value.modelsLoading) return
        model.value = key
        viewModelScope.launch {
            settingsRepository.rememberModel(wgId, key)
            spotsRepository.refreshSpot(wgId, key, maxAge = OPEN_MAX_AGE)
        }
    }

    fun toggleFavourite() {
        viewModelScope.launch {
            val now = favouritesRepository.toggle(wgId)
            effects.send(SpotEffect.Message(if (now) surf.varun.core.ui.R.string.favourite_added else surf.varun.core.ui.R.string.favourite_removed))
        }
    }

    fun setWindyOnly(enabled: Boolean) {
        viewModelScope.launch { settingsRepository.update { it.copy(filterWindyDays = enabled) } }
    }

    /** First step of a paid operation: only asks for confirmation (spec 6.5). */
    fun requestAnalysis() = local.update { it.copy(pendingConfirm = PendingConfirm.AI_ANALYSIS) }

    fun dismissConfirm() = local.update { it.copy(pendingConfirm = null) }

    /**
     * The user confirmed. [language] is the code of the language being read, the only one
     * the analysis is written in.
     */
    fun confirm(language: String) {
        val pending = local.value.pendingConfirm ?: return
        local.update { it.copy(pendingConfirm = null) }
        when (pending) {
            PendingConfirm.AI_ANALYSIS -> {
                if (uiState.value.analysisStates[language] == OnDemandState.Running) return
                onDemandRepository.acknowledge(wgId, language)
                onDemandRepository.generateAnalysis(wgId, language)
            }
        }
    }

    /** "This spot no longer exists": forget it in favourites and alerts. */
    fun removeEverywhere() {
        viewModelScope.launch {
            favouritesRepository.setFavourite(wgId, false)
            alertsRepository.deleteForSpot(wgId)
            local.update { it.copy(removedEverywhere = true) }
        }
    }

    fun focusConsumed() = local.update { it.copy(focusTime = null) }

    /** Wind to prefill the calculator with: live reading, else the forecast for now. */
    fun calculatorWind(): Double? {
        val spot = uiState.value.spot ?: return null
        return Conditions.current(spot, ZonedDateTime.now(clock))?.wind
    }

    companion object {
        val OPEN_MAX_AGE: Duration = Duration.ofMinutes(1)
        val AUTO_REFRESH: Duration = Duration.ofSeconds(60)
        val MODELS_POLL: Duration = Duration.ofSeconds(3)
        const val MODELS_MAX_POLLS = 15
    }
}
