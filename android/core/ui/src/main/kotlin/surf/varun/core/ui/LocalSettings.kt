package surf.varun.core.ui

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.res.stringResource
import androidx.core.content.ContextCompat
import surf.varun.core.model.UserSettings

/** The user's settings, provided once at the root so every screen formats alike. */
val LocalUserSettings = staticCompositionLocalOf { UserSettings() }

/**
 * Code of the language the UI is shown in ("en", "pl", "no"...). Read from the strings themselves
 * rather than the locale, so on a phone set to a language the app doesn't have it is the English
 * the reader actually sees.
 */
@Composable
@ReadOnlyComposable
fun appLanguageCode(): String = stringResource(R.string.app_language_code)

fun Context.appLanguageCode(): String = getString(R.string.app_language_code)

/**
 * This context in the app's own language, for text built without an Activity: widgets and
 * notifications. Up to Android 12 only activities get the per-app language, the application
 * context stays in the system's.
 */
fun Context.inAppLanguage(): Context = ContextCompat.getContextForLanguage(this)
