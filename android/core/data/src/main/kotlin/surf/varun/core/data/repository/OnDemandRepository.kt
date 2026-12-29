package surf.varun.core.data.repository

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import surf.varun.core.data.mapper.analysisEntities
import surf.varun.core.data.mapper.modelEntities
import surf.varun.core.data.util.ApplicationScope
import surf.varun.core.data.util.catching
import surf.varun.core.database.dao.SpotDao
import surf.varun.core.model.Spot
import surf.varun.core.network.VarunNetworkDataSource
import timber.log.Timber
import javax.inject.Inject
import javax.inject.Singleton

sealed interface OnDemandState {
    data object Idle : OnDemandState
    data object Running : OnDemandState
    data object Succeeded : OnDemandState
    data class Failed(val error: Throwable) : OnDemandState
}

/**
 * The paid operation (spec 6.5), the AI analysis. Each press may cost an LLM call, so:
 * one request per spot and language at a time (a second press joins the running one),
 * never retried automatically, run in the application scope so leaving the screen
 * or rotating doesn't cancel what may already be billed, and the result written to
 * the database so it shows up wherever the spot is on screen.
 *
 * Only ever call this from an explicit, confirmed user action - never from
 * widgets, workers or alerts.
 */
interface OnDemandRepository {
    /** State of the spot's generations by language code; a language without one is [OnDemandState.Idle]. */
    fun analysisStates(wgId: Int): Flow<Map<String, OnDemandState>>

    /** Generate the AI analysis in one language (its backend code); the others stay as they are. */
    fun generateAnalysis(wgId: Int, language: String): Deferred<Result<Spot>>

    /** Forget a finished state (e.g. after the error was shown). */
    fun acknowledge(wgId: Int, language: String)
}

@Singleton
class NetworkOnDemandRepository @Inject constructor(
    private val network: VarunNetworkDataSource,
    private val dao: SpotDao,
    @param:ApplicationScope private val scope: CoroutineScope,
) : OnDemandRepository {
    private data class Key(val wgId: Int, val language: String)

    private val states = MutableStateFlow<Map<Key, OnDemandState>>(emptyMap())
    private val running = HashMap<Key, Deferred<Result<Spot>>>()

    override fun analysisStates(wgId: Int): Flow<Map<String, OnDemandState>> =
        states.map { all -> all.filterKeys { it.wgId == wgId }.mapKeys { (key, _) -> key.language } }.distinctUntilChanged()

    override fun generateAnalysis(wgId: Int, language: String) =
        launch(Key(wgId, language)) { network.generateAnalysis(wgId, language) }

    override fun acknowledge(wgId: Int, language: String) {
        val key = Key(wgId, language)
        states.update { if (it[key] == OnDemandState.Running) it else it - key }
    }

    private fun launch(key: Key, call: suspend () -> Spot): Deferred<Result<Spot>> = synchronized(running) {
        running[key]?.takeIf { it.isActive }?.let { return it }
        states.update { it + (key to OnDemandState.Running) }
        val deferred = scope.async {
            val result = catching {
                val spot = call()
                dao.deleteAnalysis(spot.wgId)
                dao.insertAnalysis(spot.analysisEntities())
                if (spot.availableModels.isNotEmpty()) {
                    dao.deleteModels(spot.wgId)
                    dao.insertModels(spot.modelEntities())
                }
                spot
            }
            result.onFailure { Timber.w(it, "AI analysis for %d in %s failed", key.wgId, key.language) }
            states.update {
                it + (key to result.fold({ OnDemandState.Succeeded }, { error -> OnDemandState.Failed(error) }))
            }
            synchronized(running) { running.remove(key) }
            result
        }
        running[key] = deferred
        deferred
    }
}
