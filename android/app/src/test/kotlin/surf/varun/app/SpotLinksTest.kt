package surf.varun.app

import androidx.core.net.toUri
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import surf.varun.app.navigation.DeepLink
import surf.varun.app.navigation.DeepLinks
import surf.varun.core.model.Spot
import surf.varun.core.navigation.SpotRoute
import surf.varun.core.navigation.TopLevel
import surf.varun.core.testing.FakeFavouritesRepository
import surf.varun.core.testing.FakeSettingsRepository
import surf.varun.core.testing.FakeSpotsRepository
import surf.varun.core.ui.Intents

@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class SpotLinksTest {
    private val spot = Spot(wgId = 500760, name = "Jastarnia", country = "Poland", slug = "jastarnia")
    private val repository = FakeSpotsRepository(listOf(spot))

    @Before
    fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After
    fun tearDown() = Dispatchers.resetMain()

    private fun open(url: String): DeepLink = runBlocking {
        MainViewModel(FakeSettingsRepository(), FakeFavouritesRepository(), repository).resolve(DeepLinks.parse(url.toUri())!!)
    }

    @Test
    fun linksWithIdAndWithNameOpenTheSpot() {
        listOf("500760", "jastarnia", "Jastarnia", "jastarnia/tv").forEach {
            assertThat(open("https://varun.surf/spot/$it")).isEqualTo(DeepLink(TopLevel.SPOTS, SpotRoute(500760)))
        }
        assertThat(repository.refreshCalls).isEmpty()
    }

    @Test
    fun unknownNameFetchesTheListAndThenLeavesTheUserOnIt() {
        assertThat(open("https://varun.surf/spot/nowhere")).isEqualTo(DeepLink(TopLevel.SPOTS, null))
        assertThat(repository.refreshCalls).hasSize(1)
    }

    @Test
    fun sharedAddressIsReadableWhenItCanBe() {
        assertThat(Intents.spotWebUrl(spot)).isEqualTo("https://varun.surf/spot/jastarnia")
        assertThat(Intents.spotWebUrl(spot.copy(slug = null))).isEqualTo("https://varun.surf/spot/500760")
    }
}
