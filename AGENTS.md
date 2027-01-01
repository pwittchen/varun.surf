# AGENTS.md - AI Coding Assistant Context

## Project Overview

**varun.surf** is a weather forecast and real-time wind conditions dashboard designed specifically for kitesurfers. The application aggregates forecast data and live wind conditions for multiple kite spots worldwide, presenting them in a unified, easy-to-browse interface.

**Live URL**: https://varun.surf

**Project Type**: Spring Boot REST API with reactive programming, serving a single-page vanilla JavaScript frontend.

## Tech Stack

- **Backend Framework**: Spring Boot 3.5.16 (Reactive WebFlux)
- **Language**: Java 25 with preview features enabled
- **Build System**: Gradle
- **Frontend Build**: Bun (replaces npm for faster builds)
- **Key Dependencies**:
  - Spring WebFlux (reactive, non-blocking I/O)
  - Spring Security (session cookie for API access, security headers; no login)
  - Spring AI 1.0.2 (OpenAI integration)
  - Spring AI MCP server (WebFlux SSE transport)
  - Spring Actuator with Micrometer/Prometheus metrics
  - Spring AOP (retries via @Retryable)
  - OkHttp 4.12.0 (HTTP client library)
  - Gson 2.14.0 (JSON parsing and serialization)
  - JavaTuples 1.2 (tuple data structures)
  - Guava 33.7.1-jre (EvictingQueue for metrics and health history)
  - spring-dotenv 4.0.0 (environment variable loading)
- **Containerization**: Docker, deployed to GitHub Container Registry (GHCR)
- **Frontend**: Vanilla JavaScript, HTML, CSS (no framework)
- **Testing Framework**: JUnit 5, Truth 1.4.5, MockWebServer, Playwright 1.62.0 (E2E), Jacoco 0.8.13 (coverage)

## System Architecture

### Request Flow

```
User Browser (static/index.html)
    ↓ HTTP GET
REST API Controllers (/api/v1/*)
    ├─→ /api/v1/spots (all spots with forecasts)
    ├─→ /api/v1/spots/{id} (single spot, triggers IFS fetch)
    ├─→ /api/v1/spots/{id}/{model} (GFS or IFS)
    ├─→ GET /api/v1/spots/{id}/info?language=<code> (the spot's description in one language)
    ├─→ POST /api/v1/spots/{id}/analysis (on-demand AI analysis, cached 24h)
    ├─→ POST /api/v1/spots/{id}/icm (fetch the ICM forecast by name, for the Android app)
    ├─→ /api/v1/wind (hourly wind for all spots on one shared grid, for the maps)
    ├─→ /api/v1/forecast/{wgId} (one spot's full hourly forecast: wind, temp, rain, cloud, pressure, waves)
    ├─→ /api/v1/sponsors (sponsors list)
    ├─→ /api/v1/status (system status, uptime, counts)
    ├─→ /api/v1/status/history (health check history, uptime %, latency)
    ├─→ /api/v1/status/sources (forecast, live station and spots data sources)
    ├─→ /api/v1/status/forecast (how far the running forecast sweep got)
    ├─→ /api/v1/metrics (application metrics)
    ├─→ /api/v1/health (health check)
    ├─→ /api/v1/session (hands out the SESSION cookie the rest of the API needs)
    └─→ /llms/*.md (LLM-friendly Markdown for spots, countries and wind)
    ↓
AggregatorService (orchestrates with Java 25 StructuredTaskScope)
    ├─→ ForecastService ─→ Windguru API (GFS & IFS models)
    ├─→ CurrentConditionsService ─→ Weather Stations (14 strategies)
    ├─→ GoogleMapsService ─→ Google Maps (coordinates)
    ├─→ AiServiceEn/AiServicePl ─→ LLM Provider (OpenAI)
    ├─→ MetricsHistoryService ─→ Prometheus metrics with history
    └─→ HealthHistoryService ─→ Health check history (90 data points)
```

### Core Services

#### 1. AggregatorService (`service/AggregatorService.java`)
**Purpose**: Central data orchestration and caching layer using Java 25 structured concurrency.

**Scheduled Tasks** (run in parallel with `@Async`):
- **Forecasts**: Every 3 hours - GFS model, daily + hourly for all ~940 spots
- **Current Conditions**: Every 1 minute - real-time wind data
- **On-demand eviction**: Every 1 hour - drops expired AI analyses

Nothing scheduled calls an LLM. The AI analysis is the only paid operation, and it
is generated only when a visitor presses a button - see On-Demand Generation below.

**Java 25 StructuredTaskScope**:
- Uses virtual threads via `Thread.ofVirtual().factory()`
- Scoped concurrent execution with automatic cleanup
- Subtasks tracked within scopes (ShutdownOnFailure or default)
- `.block()` is allowed within StructuredTaskScope contexts

**Semaphore-based Rate Limiting**:
- `forecastLimiter`: 32 concurrent Windguru API calls
- `currentConditionsLimiter`: 32 concurrent weather station calls
- `discoveryLimiter`: 16 concurrent model discovery calls
- Prevents overwhelming external APIs
- There is no LLM limiter any more: on-demand generation is one call per button
  press, deduplicated per spot by the in-flight maps and rate limited at nginx
  (`zone=llm`, 20r/m per IP)

**In-Memory Caches** (ConcurrentHashMap):
1. `forecastCache: Map<Integer, ForecastData>` - daily, Map<ForecastModel, List<Forecast>> hourly
2. `currentConditions: Map<Integer, CurrentConditions>` - latest wind data
3. `currentConditionsHistory: Map<Integer, EvictingQueue<CurrentConditions>>` - 12h history
4. `aiAnalyses: Map<AnalysisLanguage, Map<Integer, GeneratedAnalysis>>` - AI summaries,
   one cache per website language, each entry with its generation time, 24h TTL
5. `aiAnalysisInFlight: Map<String, Mono<String>>`
   - single-flight, so concurrent callers share one generation
6. `hourlyForecastCacheTimestamps: Map<Integer, Long>` - 3h TTL for IFS
7. `locationCoordinates: Map<Integer, Coordinates>` - parsed GPS coordinates
8. `spotPhotos: Map<Integer, String>` - spot photo URLs
9. `spots: ConcurrentMap<Integer, Spot>` - loaded at startup

**On-Demand Multi-Model Discovery**:
- When `/api/v1/spots/{id}` is accessed, triggers async `fetchForecastsForAllModels()`
- Discovers and fetches all 40+ Windguru forecast models concurrently
- `discoveryLimiter` semaphore (16 permits) controls concurrency
- Caches for 3 hours to avoid redundant API calls
- Uses synchronized locks per spot to prevent duplicate fetches
- `AvailableModel` records expose discovered models (key + displayName) to the frontend

#### 2. ForecastService (`service/forecast/ForecastService.java`)
**Purpose**: Fetch and parse weather forecast data from Windguru.

**Dynamic Multi-Model Support**:
- 40+ forecast models defined in `ForecastModel` enum (GFS, IFS, ICON, NAM, HRRR, AROME, etc.)
- Each model has a `modelKey` (Windguru API key) and `displayName` (human-readable)
- GFS is the default model; all others are discovered on-demand per spot

**ICM UM 4 km** (`IcmForecastService`, Poland and Czech Republic only):
- The one model not taken from Windguru. Fetched in `fetchForecastsForAllModels`
  next to the Windguru models (outside the discovery limiter - it is another host)
- Reads the JSON behind the app.meteo.pl meteogram: `GET
  https://devmgramapi.meteo.pl/meteorograms/available` for the latest run, then
  `POST /meteorograms/um4_120` (fallback `um4_60`) with
  `{"point":{"lat","lon"},"date":<run>}`
- 120 hourly rows: wind, gusts, direction (meteorological), temperature, rain,
  cloud cover and pressure, rendered in Europe/Warsaw time
- Free, no LLM. ICM retired the old meteogram images (`mgram_pict.php` now serves a
  "new app" banner), which a vision model used to read on demand
- Builds `Spot.icmUrl` as `https://app.meteo.pl/meteogram/{lat},{lon}`

**Data Format**:
- Fetches text-based exports from Windguru micro API
- Parses using regex patterns (model-specific URLs via `modelKey`)
- Returns `ForecastData(daily, Map<ForecastModel, List<Forecast>> hourly)`

**Data Included**:
- Wind speed/gust (knots)
- Direction (degrees + cardinal via WeatherForecastMapper)
- Temperature (Celsius)
- Precipitation (mm)
- Timestamps (hourly or daily)

#### 3. CurrentConditionsService (`service/live/CurrentConditionsService.java`)
**Purpose**: Fetch real-time wind conditions from weather stations.

**Strategy Pattern**:
- `FetchCurrentConditions` interface
- `FetchCurrentConditionsStrategyBase` abstract class
- 14 strategy implementations for weather stations:
  - `FetchCurrentConditionsStrategyWiatrKadynyStations` (Poland - Kadyny, Puck, Mrzeżyno)
  - `FetchCurrentConditionsStrategyPodersdorf` (Austria - Neusiedler See)
  - `FetchCurrentConditionsStrategyPodersdorfScpodo` (Austria - Podersdorf, scpodo.at)
  - `FetchCurrentConditionsStrategyPuck` (Poland)
  - `FetchCurrentConditionsStrategyTurawa` (Poland)
  - `FetchCurrentConditionsStrategyTurawaWunderground` (Poland - Turawa South, Weather Underground PWS dashboard page)
  - `FetchCurrentConditionsStrategyMB` (Poland - Mrzeżyno)
  - `FetchCurrentConditionsStrategyTarifaArteVida` (Spain - Tarifa)
  - `FetchCurrentConditionsStrategyMietkow` (Poland)
  - `FetchCurrentConditionsStrategySvencele` (Lithuania)
  - `FetchCurrentConditionsStrategyElMedano` (Spain - Tenerife)
  - `FetchCurrentConditionsStrategyLeBarcares` (France - winds-up.com)
  - `FetchCurrentConditionsStrategyPrasonisi` (Greece - Rhodes)
  - `FetchCurrentConditionsStrategySilvaplana` (Switzerland - kitesailing.ch)

**Process**:
- Scrapes HTML from station websites
- Parses real-time wind data
- Filters empty conditions (not cached)
- Returns CurrentConditions with timestamp

**Data Included**:
- Wind speed/gust (knots)
- Direction (degrees + cardinal)
- Temperature (Celsius)
- Updated timestamp

#### 4. AiService (`service/ai/AiService.java`, `AiServiceEn.java`, `AiServicePl.java`)
**Purpose**: Generate AI-powered forecast summaries (optional, experimental feature).

**Language-Specific Implementations**:
- `AiServiceEn` - English summaries, and every other website language through
  `fetchAiAnalysisIn(language, ...)` (the English prompt plus an instruction)
- `AiServicePl` - Polish language summaries
- Both extend abstract `AiService` base class

**Configuration**:
- Disabled by default: `app.feature.ai.forecast.analysis.enabled: false`
- Provider: OpenAI (gpt-6-luna), generated on demand only

**Professional Prompt Engineering**:
- System role: Professional kitesurfing weather analyst
- Kite size recommendations:
  - Below 8 kts: not rideable
  - 8-11 kts: foil only
  - 12-14 kts: large kite (12-17 m²)
  - 15-18 kts: medium kite (11-12 m²)
  - 19-25 kts: small kite (9-10 m²)
  - 28+ kts: very small kite (5-7 m²)
- Custom context: `SpotInfo.llmComment` - an optional per-spot prompt fragment in
  `spot-info/en.json` and `pl.json`, read from the `SpotInfo` matching the analysis language
  (`spotInfo` for EN, `spotInfoPL` for PL, falling back to EN)
- Forecast data: the spot's `HourlyForecast` - the same data
  `/api/v1/forecast/{wgId}` serves (TOON:
  `time|wind|gust|dir|temp|rain|cloud|pressure` plus `|wave|wavePeriod|waveDir`
  for spots that have waves). Daily averages used to be included and were
  dropped: they hide the hours a session actually happens in
- Resolution: hourly for `AiService.DETAILED_HOURS` (48), then every
  `COARSE_STRIDE` (3) hours, which is what Windguru itself provides past ~3 days
- Daylight only: rows outside `FIRST_DAY_HOUR` (6) - `LAST_DAY_HOUR` (21) are
  dropped, and the prompt tells the model to analyse only the hours present, so
  it never names a night window (~48 rows over 5 days)
- Wave columns are dropped for spots with no wave data, so the header never
  promises a column the rows don't carry
- Lets the summary name hour ranges ("Saturday 13:00-18:00") and catch rideable
  windows a daily average hides
- A spot with no hourly forecast gets no analysis; nothing else in the prompt
  carries a forecast
- Output: 3-4 sentence objective summary (no emojis)

**Streaming Implementation**:
```java
chatClient.prompt().user(prompt)
    .stream().content()
    .delayElements(Duration.ofSeconds(1))
    .timeout(Duration.ofSeconds(15))
    .retry(3)
    .collectList()
    .map(list -> String.join("", list))
```

#### 5. GoogleMapsService (`service/map/GoogleMapsService.java`)
**Purpose**: Convert location URLs to Coordinates objects.

**URL Processing**:
- Unshortens goo.gl and maps.app.goo.gl links (max 5 redirects)
- Extracts coordinates from @lat,lng format
- Parses /place/ locations
- Returns Coordinates record with latitude/longitude

**Features**:
- Lazy-loaded on first spot access
- Coordinates cached in `locationCoordinates` map
- 5-second timeout with reactive error handling

**OkHttp Client**:
- Custom client with redirect disabled (manual handling)
- HEAD requests for efficiency
- Follows 3xx redirects manually

#### 6. SpotsController (`controller/SpotsController.java`)
**Purpose**: REST API endpoints for kite spots.

**Endpoints**:
- `GET /api/v1/spots` - All spots with cached data (Flux<Spot>)
- `GET /api/v1/spots/{id}` - Single spot with GFS forecast (Mono<Spot>)
  - Triggers async fetchForecastsForAllModels() for IFS
- `GET /api/v1/spots/{id}/{model}` - Single spot with model selection
  - model: any valid ForecastModel key (e.g. "gfs", "ifs", "icon", "hrrr", etc.)
  - Triggers async model discovery if not cached
- `GET /api/v1/wind?hours=N` - Hourly wind for every spot on one shared time grid (Mono<WindTimeline>)
  - `/api/v1/spots` strips `forecastHourly` (megabytes across ~940 spots), so the
    map's forecast timeline reads this instead
  - `HourlyForecastMapper` projects each spot's hourly GFS forecast onto one shared
    grid and emits wind/gusts/direction as parallel arrays (roughly 100 KB gzipped
    for 120 hours across the current spot list, growing with it); samples are held
    forward across the three-hourly stride the forecast drops to after ~3 days
  - `hours` says how far the grid reaches (default 120, capped at 16 days): a
    desktop map asks for the whole forecast run, a phone for the five days its
    slider has room for. The grid ends where the forecast stops covering most
    spots, so an over-long request returns what there is
- `GET /api/v1/forecast/{wgId}` - One spot's full hourly forecast (Mono<ResponseEntity<HourlyForecast>>)
  - Same grid, but every field: wind, gusts, direction, temp, rain, cloud,
    pressure and waves. A single spot can afford what the all-spots timeline
    has to leave out (~24 KB vs ~210 KB for all spots' wind alone)
  - 404 for an unknown spot; a known spot with no forecast cached yet is 200 with
    no hours

**Response Processing**:
- Enriches spots with cached forecasts, conditions, AI analysis
- Returns 404 if spot not found
- Uses `doOnSuccess()` for async operations
- Uses SpotsControllerMetrics for request tracking

#### 7. StatusController (`controller/StatusController.java`)
**Purpose**: REST API endpoints for system status.

**Endpoints**:
- `GET /api/v1/health` - Simple health check (returns `{"status": "UP"}`)
- `GET /api/v1/status` - Detailed status including:
  - Application version
  - Uptime (formatted and in seconds)
  - Spots count
  - Countries count
  - Live stations count
- `GET /api/v1/status/history` - Health check history (90 points) plus a summary:
  total checks, successful checks, uptime percentage, average latency, oldest
  check timestamp, and whether the app is currently healthy
- `GET /api/v1/status/sources` - Data sources: forecast sources (pinged live in a
  StructuredTaskScope), live station sources, and spots data sources
- `GET /api/v1/status/forecast` - How far the forecast sweep got: whether one is
  running, and how many spots it has completed, fetched, found empty and failed.
  The sweep publishes spot by spot, so the main page reads this to say the list is
  still filling in rather than looking finished

#### 8. MetricsController (`controller/MetricsController.java`)
**Purpose**: REST API endpoints for application metrics.

**Endpoints**:
- `GET /api/v1/metrics` - Full metrics (session cookie only, no password)
- `GET /api/v1/metrics/history` - Metrics history over time (60 points, sampled every 5s)

**Metrics Exposed**:
- Gauges: spots total, countries total, live stations, cache sizes
- Counters: forecasts/conditions/AI fetch counts (total/success/failure)
- Timers: fetch durations
- JVM metrics: heap, threads, GC, CPU
- HTTP client metrics: requests, connections, durations

#### 9. SponsorsController (`controller/SponsorsController.java`)
**Purpose**: REST API endpoints for sponsors.

**Endpoints**:
- `GET /api/v1/sponsors` - Main sponsors (Flux<Sponsor>)
  - Filters by `isMain: true` flag

**Data Source**:
- Loaded from `sponsors.json` at startup
- Managed by SponsorsService
- JsonSponsorsDataProvider handles JSON parsing

#### 10. LlmController (`controller/LlmController.java`)
**Purpose**: LLM-friendly Markdown rendering of the cached spot data (`text/markdown`).

**Endpoints**:
- `GET /llms/spots.md` - All spots with live conditions and forecast summary
- `GET /llms/spots/{id}.md` - Single spot with its full hourly forecast
- `GET /llms/spots/{id}/wind.md` - One spot's wind hour by hour; query parameters
  `hours` (default 72) and `minWind` (knots, default: every hour)
- `GET /llms/wind.md` - Every spot reaching a given wind speed in the hours ahead,
  strongest first; query parameters `minWind` (default 12), `hours` (default 24),
  `country` (name or slug) and `limit` (default 20, max 100)
- `GET /llms/countries.md` - Country index
- `GET /llms/countries/{slug}.md` - Spots in one country
- `GET /llms/articles.md`, `GET /llms/articles/{slug}.md` - The articles; `language` picks one of the 18 (default English)

The wind documents render the same grid-aligned hourly data `/api/v1/forecast/{wgId}`
and `/api/v1/wind` serve. `LlmController.renderWindForecast` and
`renderWindySpots` are static and shared with the `get_wind_forecast` and
`find_windy_spots` MCP tools, so both surfaces stay identical.

**Notes**:
- Rendered from the AggregatorService caches, no session cookie required
- Served with `no-store` by `CacheControlFilter`

#### 11. SeoController (`controller/SeoController.java`)
**Purpose**: Server-rendered entry points for crawlers and link previews.

**Endpoints**:
- `GET /spot/{slug}` - Spot page with meta tags, e.g. `/spot/jastarnia`; `/spot/{slug}/tv` is its TV view
- `GET /spot/{id}[/tv]` - The address from before the slugs, 301 to the slug (404 for an unknown spot)
- `GET /country/{countryName}` - Country page with meta tags
- `GET /sitemap.xml` - Sitemap covering all spots and countries

**Data Source**:
- `SeoService` (`service/seo/SeoService.java`) builds the markup from cached spots
- `SpotSlugs` (`data/spots/SpotSlugs.java`) gives every spot a unique slug when the list is loaded

#### 12. McpToolService (`service/mcp/McpToolService.java`)
**Purpose**: Exposes the spot data as MCP tools over the Spring AI MCP server.

**Tools**:
- `list_spots`, `get_spot`, `find_spot_by_name`
- `get_wind_forecast` - one spot's grid-aligned hourly wind, gusts and direction
  (the data behind `/api/v1/forecast/{wgId}`), optionally trimmed to a span and a
  minimum wind speed
- `find_windy_spots` - every spot's hourly wind at once (the data behind
  `/api/v1/wind`), reduced to the spots that reach a given wind speed, with the
  hours, peak wind, gusts and direction; optionally scoped to one country
- `list_countries`, `get_spots_by_country`, `get_status`
- `list_articles`, `get_article` - the articles (`ArticleMcpTools`)

**Configuration**:
- Registered as a `ToolCallbackProvider` in `config/McpConfig.java`
- Server settings under `spring.ai.mcp.server` (SSE at `/mcp/sse`, messages at `/mcp/message`)

### Data Models

#### Spot (`model/spot/Spot.java`)
Primary domain object representing a kite spot.
```java
public record Spot(
    int id,
    int wgId,                       // Windguru spot ID
    String name,
    String country,
    String slug,                    // unique, the spot's address: /spot/{slug}
    String windguruUrl,
    String windguruFallbackUrl,     // optional fallback for forecasts
    List<Forecast> forecast,
    List<Forecast> forecastHourly,
    CurrentConditions currentConditions,
    List<CurrentConditions> currentConditionsHistory,
    Map<String, AiAnalysis> aiAnalyses, // by language code, read by the website
    String aiAnalysisEn,            // for the Android app up to 1.1.2: both languages or neither
    String aiAnalysisPl,
    String aiAnalysisEnCreatedAt,   // ISO-8601 instant, when the analysis was written
    String aiAnalysisPlCreatedAt,
    String spotPhotoUrl,
    Coordinates coordinates,
    SpotInfo spotInfo,
    SpotInfo spotInfoPL,
    List<Sponsor> sponsors,
    List<AvailableModel> availableModels, // dynamically discovered forecast models
    String lastUpdated
) {}
```

#### Forecast (`model/forecast/Forecast.java`)
Hourly weather forecast data point.
```java
public record Forecast(
    String time,                    // ISO 8601 timestamp
    double windSpeed,               // in knots
    double gust,                    // in knots
    int directionDeg,               // 0-360 degrees
    String directionCardinal,       // N, NE, E, SE, S, SW, W, NW
    double tempC,                   // temperature in Celsius
    double precipMm                 // precipitation in millimeters
) {}
```

#### CurrentConditions (`model/live/CurrentConditions.java`)
Real-time weather station data.
```java
public record CurrentConditions(
    double windSpeed,               // in knots
    double gust,                    // in knots
    int directionDeg,               // 0-360 degrees
    String directionCardinal,       // N, NE, E, SE, S, SW, W, NW
    double tempC,                   // temperature in Celsius
    String updatedAt                // ISO 8601 timestamp
) {}
```

#### SpotInfo (`model/spot/SpotInfo.java`)
Static metadata about a kite spot.
```java
public record SpotInfo(
    String description,
    String waterType,               // sea, lake, lagoon, etc.
    String bestWind,                // preferred wind directions
    String hazards,                 // rocks, shallow water, etc.
    String season                   // best season for kiting
) {}
```

## Data Sources

### Static Data: spots.json
- **Location**: `src/main/resources/spots.json`
- **Size**: ~940 kite spots across 59 countries
- **Coverage**: Poland, Germany, Denmark, Netherlands, France, Spain, Portugal, Italy, Greece, Croatia and the Balkans, Lithuania/Latvia/Estonia, Sweden, Norway, the United Kingdom, Austria, Switzerland, Brazil, Egypt, South Africa, and more
- **Content**: Each spot contains:
  - Basic info (id, name, country, coordinates)
  - URLs (Windguru, Windfinder, ICM, webcam)
- **Descriptions**: `src/main/resources/spot-info/<code>.json`, one file per language, keyed by `wgId`
  (water type, best wind directions, hazards, best season)
- **Loading**: Parsed on startup by `JsonSpotsDataProvider`, which adds the English and Polish
  descriptions from `SpotInfoTranslations` to each spot (`spotInfo` / `spotInfoPL`)

### External APIs
- **micro.windguru.cz**: Text-based weather forecast exports (parsed via regex)
- **Weather stations** (14 integrations):
  - wiatrkadyny.pl (Poland - Kadyny, Puck, Mrzeżyno, etc.)
  - kiteriders.at and scpodo.at (Austria - Podersdorf, Neusiedler See)
  - Turawa station and Weather Underground PWS dashboard (Poland - Turawa)
  - Mietków station (Poland)
  - Svencele station (Lithuania)
  - Tarifa Arte Vida (Spain)
  - El Medano (Tenerife, Spain)
  - winds-up.com (France - Le Barcarès)
  - prasonisi.com (Greece - Rhodes)
  - kitesailing.ch (Switzerland - Silvaplana)

## Configuration

### application.yml
Primary configuration file located at `src/main/resources/application.yml`.

Key configuration sections:
```yaml
server:
  port: 8080

app:
  feature:
    ai:
      forecast:
        analysis:
          enabled: false           # AI analysis feature flag (default: off)
  session:
    max-age-seconds: 86400           # SESSION cookie max age (24 hours)
    secret: ${APP_SESSION_SECRET:}   # signs the SESSION cookie; random if unset
  proxy:                                  # Oxylabs residential proxy, off by default
    oxylabs:
      host: pr.oxylabs.io
      port: 7777
      username: ${OXYLABS_USERNAME:}
      password: ${OXYLABS_PASSWORD:}
      country: ${OXYLABS_COUNTRY:}        # optional exit country, e.g. PL
    windguru:
      enabled: ${OXYLABS_WINDGURU_ENABLED:false}       # micro.windguru.cz forecasts and model discovery
    live-stations:
      enabled: ${OXYLABS_LIVE_STATIONS_ENABLED:false}  # the 14 live station strategies
    other:
      enabled: ${OXYLABS_OTHER_ENABLED:false}          # Google Maps, ICM meteo.pl, source pings

spring:
  ai:
    openai:
      api-key: ${OPENAI_API_KEY}  # Set via environment variable
      chat:
        options:
          model: gpt-6-luna        # Model for OpenAI provider
          temperature: 1.0         # reasoning models accept only 1, Spring AI defaults to 0.7
          reasoning-effort: low
    mcp:
      server:
        enabled: true              # MCP server
        name: varun-surf
        type: ASYNC
        sse-endpoint: /mcp/sse
        sse-message-endpoint: /mcp/message

management:
  endpoints:
    web:
      exposure:
        include: health,metrics,prometheus
  prometheus:
    metrics:
      export:
        enabled: true
```

### Environment Variables
- `OPENAI_API_KEY`: Required when AI analysis feature is enabled
- `APP_SESSION_SECRET`: Optional secret signing the SESSION cookie. Without it a random one
  is generated at startup, so cookies stop working after a restart and are not shared
  between the blue and green containers
- `OXYLABS_USERNAME` / `OXYLABS_PASSWORD`: Optional Oxylabs residential proxy credentials.
  Only used by the targets switched on under `app.proxy.*` (`windguru`, `live-stations`,
  `other`), all off by default; a target switched on without them goes direct and logs a
  warning. OpenAI is never proxied
- `OXYLABS_COUNTRY`: Optional exit country for the proxy (ISO code, e.g. `PL`)
- `CLOUDFLARE_ZONE_ID` / `CLOUDFLARE_API_TOKEN`: Optional, used by `deployment.sh` to purge the cache after deploy

## Build & Run Commands

### Local Development
```bash
# Build only
./gradlew build

# Build and run locally
./gradlew bootRun

# Run unit tests
./gradlew test

# Run E2E tests (headless mode for CI)
./gradlew testE2e

# Run E2E tests (visible browser for debugging)
./gradlew testE2eNoHeadless

# Run with coverage
./gradlew test jacocoTestReport

# Clean build
./gradlew clean build
```

### Docker
```bash
# Build Docker image
docker build -t varun-surf .

# Run container
docker run -p 8080:8080 varun-surf

# Run with OpenAI key
docker run -p 8080:8080 -e OPENAI_API_KEY=your_key varun-surf
```

### Gradle Tasks
- `./gradlew bootRun` - Run Spring Boot application
- `./gradlew test` - Run unit tests
- `./gradlew testE2e` - Run E2E tests (headless)
- `./gradlew testE2eNoHeadless` - Run E2E tests (visible browser)
- `./gradlew build` - Build JAR
- `./gradlew clean` - Clean build artifacts
- `./gradlew jacocoTestReport` - Generate test coverage report

## Development Guidelines

### Code Style & Conventions
1. **Java Version**: Use Java 25 with preview features enabled
2. **Reactive Programming**: Use WebFlux reactive types (`Mono`, `Flux`) throughout
3. **Immutability**: Prefer records over classes for data models
4. **Null Safety**: Use `Optional` where appropriate, avoid null returns
5. **Error Handling**: Use reactive error operators (`onErrorResume`, `onErrorReturn`)
6. **Logging**: Use SLF4J with appropriate log levels
7. **Naming**: Follow Java conventions (camelCase, descriptive names)
8. **Generated Assets**: Do not edit `.html`, `.css`, or `.js` files inside `src/main/resources/static`; they are minified outputs generated during the build. Source files are in `src/frontend/`.

### Reactive Programming Rules
- **Never block**: Avoid blocking operations in reactive chains
- **No** `block()` or `blockFirst()` calls in production code
- **Use reactive HTTP clients**: OkHttp with reactive wrappers
- **Schedule work**: Use `Schedulers` for CPU-intensive or blocking operations
- **Compose reactively**: Chain operations with `map`, `flatMap`, `filter`, etc.

### Testing Standards
- **Framework**: JUnit 5 (Jupiter)
- **Assertions**: Google Truth library (`assertThat()`)
- **Mocking**: Mockito for service mocking
- **HTTP Mocking**: MockWebServer for external API calls
- **E2E Testing**: Playwright with Chromium browser
- **Coverage Target**: Minimum 80% code coverage
- **Test Structure**: Given-When-Then or Arrange-Act-Assert
- **Test Naming**: `methodName_scenario_expectedBehavior()`

### E2E Testing
- **Framework**: Playwright with Chromium browser
- **Location**: `src/e2e/java/com/github/pwittchen/varun/e2e/`
- **Base Class**: `BaseE2eTest` - starts embedded Spring Boot app, manages Playwright lifecycle
- **Test Classes**:
  - `MainPageE2eTest` - main page functionality (spots grid, search, country filter, view toggles, theme, modals)
  - `SingleSpotE2eTest` - single spot view (forecast tabs, model dropdown, chart view, navigation)
  - `StatusPageE2eTest` - status page (system status, API endpoints, service info, refresh)
- **Commands**:
  - `./gradlew testE2e` - run in headless mode (for CI)
  - `./gradlew testE2eNoHeadless` - run with visible browser (for debugging)
- **Configuration**:
  - Tests start embedded Spring Boot server on port 8080
  - Default timeout: 60s, navigation timeout: 90s
  - Viewport: 1920x1080

### Code Organization
```
src/main/java/com/github/pwittchen/varun/
├── Application.java                 # Spring Boot entry point
├── config/                          # Configuration classes
│   ├── GsonConfig.java             # Gson bean configuration
│   ├── LLMConfig.java              # Spring AI ChatClient configuration
│   ├── NettyConfig.java            # WebFlux Netty tuning
│   ├── AsyncConfig.java            # Async executor configuration
│   ├── MetricsConfig.java          # Micrometer metrics configuration
│   ├── OkHttpClientConfig.java     # OkHttp client beans (default, Windguru, live stations)
│   ├── OxylabsProxy.java           # optional Oxylabs residential proxy, per target
│   ├── CorsConfig.java             # CORS configuration
│   ├── WebConfig.java              # WebFlux configuration
│   ├── SecurityConfig.java         # Spring Security (session filter, no login)
│   ├── SessionTokenService.java    # signed stateless SESSION cookie token (24h, httpOnly, Lax)
│   ├── SessionAuthenticationFilter.java # Session-based API access gating (WebFilter)
│   ├── CacheControlFilter.java     # Cache-Control headers (cache busting)
│   ├── McpConfig.java              # MCP tool callback provider
│   └── LoggingFilter.java          # Request/response logging
├── controller/                      # REST controllers
│   ├── SpotsController.java        # /api/v1/spots, /api/v1/wind, /api/v1/forecast
│   ├── SponsorsController.java     # /api/v1/sponsors endpoints
│   ├── SessionController.java      # /api/v1/session (hands out the SESSION cookie)
│   ├── StatusController.java       # /api/v1/status, /api/v1/health
│   ├── MetricsController.java      # /api/v1/metrics endpoints
│   ├── LlmController.java          # /llms/*.md (Markdown for LLMs)
│   ├── SeoController.java          # /spot/{slug}, /country/{name}, /sitemap.xml
│   └── ArticlesController.java     # /articles, /article/{slug}, see docs/ARTICLES.md
├── data/                            # Data providers
│   ├── spots/
│   │   ├── JsonSpotsDataProvider.java
│   │   └── SpotsDataProvider.java (interface)
│   └── sponsors/
│       ├── JsonSponsorsDataProvider.java
│       └── SponsorsDataProvider.java (interface)
├── exception/                       # Custom exceptions
│   ├── FetchingForecastException.java
│   ├── FetchingCurrentConditionsException.java
│   ├── FetchingAiForecastAnalysisException.java
│   └── FetchingForecastModelsException.java
├── mapper/                          # Data transformation
│   ├── WeatherForecastMapper.java  # Degrees → cardinal directions
│   └── HourlyForecastMapper.java   # Hourly forecasts onto one shared time grid
├── metrics/                         # Micrometer metrics
│   ├── AggregatorServiceMetrics.java
│   ├── SpotsControllerMetrics.java
│   └── HttpClientMetricsEventListener.java
├── model/                           # Domain models (records)
│   ├── forecast/                   # Forecast, ForecastData, ForecastModel (40+ models), AvailableModel,
│   │                               # HourlyForecast, WindTimeline, ForecastWg
│   ├── spot/                       # Spot, SpotInfo
│   ├── sponsor/                    # Sponsor
│   ├── live/                       # CurrentConditions, filter/
│   ├── map/                        # Coordinates
│   └── status/                     # Uptime, SourceHealthResult
└── service/                         # Business logic
    ├── AggregatorService.java       # Main orchestrator
    ├── ai/                          # AI services
    │   ├── AiService.java          # Abstract base
    │   ├── AiServiceEn.java        # English summaries
    │   └── AiServicePl.java        # Polish summaries
    ├── forecast/                    # Forecast services
    │   ├── ForecastService.java
    │   ├── IcmForecastService.java
    │   └── ForecastAverageCalculator.java
    ├── live/                        # Current conditions
    │   ├── CurrentConditionsService.java
    │   ├── FetchCurrentConditions.java
    │   ├── FetchCurrentConditionsStrategyBase.java
    │   └── strategy/               # 14 weather station strategies
    ├── map/                         # Map services
    │   └── GoogleMapsService.java
    ├── mcp/                         # MCP tools over the spot data
    │   └── McpToolService.java
    ├── seo/                         # Server-rendered pages and sitemap
    │   └── SeoService.java
    ├── sponsors/                    # Sponsor services
    │   └── SponsorsService.java
    ├── metrics/                     # Metrics services
    │   └── MetricsHistoryService.java
    └── health/                      # Health services
        ├── HealthHistoryService.java # Health check history (90 points)
        └── HealthCheckResult.java   # Health check result record
```

## Deployment

### CI/CD Pipeline
- **Platform**: GitHub Actions
- **Workflows**:
  - `ci.yml`: builds the project and runs tests with Gradle
  - `cd.yml`: runs CI, builds and pushes the Docker image to GHCR, deploys to production, creates a GitHub release
  - `cli.yml`: fmt, clippy, tests and cargo-deny of the Rust CLI in `cli/`; on a `cli-v*` tag, the
    platform archives, a GitHub Release (not marked latest) and a check that the install script installs it
  - `deps.yml`: scheduled dependency updates
  - A pushed commit whose message contains `#no-deploy` builds nothing: `ci.yml`, `android.yml` and `cli.yml` skip their jobs (only the last commit of a push is checked; tags, pull requests and manual runs are unaffected)
- **Triggers**: Push to master, pull requests
- **Container Registry**: ghcr.io/pwittchen/varun.surf

### Production Deployment
- **Environment**: VPS (Virtual Private Server)
- **Deployment Script**: `deployment.sh` (helper for VPS deployment)
- **Process**: Pull Docker image from GHCR, restart container
- **Monitoring**: Application logs via Docker

## Feature List

Implemented features (complete):
- Single-page view of all kite spots with forecasts and live conditions
- Live wind data refreshed every minute (auto-refresh in frontend)
- Live conditions history (12h rolling window)
- Weather forecasts updated every 3 hours
- Detailed spot information (description, water type, hazards, best season)
- External links (Windguru, Windfinder, ICM model, webcam)
- Country-based filtering
- Search functionality (by spot name), focused from anywhere with the "/" key,
  with suggestions of matching spots that open the spot picked
- Header search on the single spot page (desktop only), which jumps straight to
  another spot instead of filtering a list
- Favorites system (localStorage-based)
- Custom spot ordering with drag-and-drop
- Dark/light theme toggle
- 2-column / 3-column view toggle
- Mobile-responsive design
- Kite size calculator (based on weight and wind speed)
- Board size calculator
- AI forecast analysis (experimental, disabled by default, in every website language)
- Prometheus metrics export (/actuator/prometheus)
- Custom metrics dashboard (/api/v1/metrics)
- Status page with uptime and stats, linking to the metrics page and the GitHub repository
- Sources page (/sources) with spots, forecast and live station data sources
- MCP page (/mcp, "MCP" in the sidebar) with the MCP endpoint, install command, JSON config
  and llms.txt; /tools redirects to it
- CLI page (/cli, "CLI" in the sidebar) with the CLI install command and examples
- Articles (/articles, "Articles" in the sidebar) in every language, each at its own address, rendered on the
  server with live wind, maps and the calculator built in; stored as JSON, see docs/ARTICLES.md
- Short link /android redirecting to the app's Google Play listing (`WebConfig`)
- Health check history (90 data points, 1-minute intervals)
- Session cookie authentication (API access gated behind SESSION cookie)
- Dynamic multi-model forecast support (40+ Windguru models)
- Automatic language detection from browser settings, English when the browser's
  language is not supported
- Translations in 18 languages (EN, PL, DE, ES, PT, PT-BR, IT, FR, DA, SV, NL, CS, NO, EL, HR, ET, LT, LV; the list is
  `common/languages.js`, dictionaries other than EN/PL are lazy-loaded files in
  `common/translations/`; spot descriptions other than EN/PL are in
  `src/main/resources/spot-info/<code>.json`) across every page, the status, sources, MCP, CLI and
  metrics pages included (markup copy via `data-i18n`, rendered copy via
  the `toolsPage.setup({onLanguageChange})` callback)
- Stale live conditions indicators (yellow for outdated data, >=1 hour old)
- Fallback weather station mechanism (automatic switch when primary returns stale data)
- Interactive wind map: marker clustering, wind field overlay (heatmap +
  animated particles) behind an on/off toggle, a matching spot visibility toggle
  (hiding the markers and clusters leaves the field alone on the map), layer
  switcher and an hourly forecast timeline (the whole forecast run on a desktop,
  five days on a phone)
- Globe view (`/globe`, desktop only, `common/globe.js`): the map's spots and wind
  field on a rotating orthographic globe drawn on canvas, with the same filters,
  popups, clusters, side peek and forecast timeline; field reach, particle
  motion and cluster radius reuse the map's constants at an equivalent Leaflet
  zoom; d3-geo and world-atlas loaded lazily from unpkg
- Wind map popups carrying wind, gusts and direction for the hour the forecast
  slider stands on, rewritten in place as it steps (the page's own spot included)
- Spot side peek on the main map (desktop only): a panel over the right edge of
  the map carrying the spot's links, live readout, daily forecast and
  description, opened from a button the popup gains next to everything it
  already carried, closed with its own button or Escape, and left behind for the
  spot page by the button in its footer
- Running version shown next to the about modal title, fetched from
  /api/v1/status the first time the modal opens and cached for the session
- Sidebar navigation shared by every page, with a mobile drawer
- Command palette (Ctrl/Cmd+K) on every page with the sidebar: spots, countries
  and commands (`common/commandPalette.js`), plus "G then S/G/L/M/O/A" for the views
  and J/K, Enter and F to walk, open and star spots on the main page
- View switch and filter chips in the main page header (desktop); theme and
  language in a settings menu at the bottom of the sidebar
- Embeddable spot widget (/embed) with conditions, forecast or map view (satellite/light, wind field, 5-day forecast slider) and language selection
- TV view (/tv) for a full-screen spot display
- SEO pages rendered server-side (/spot/{slug}, /country/{name}) and /sitemap.xml
- MCP server exposing the spot data as tools (/mcp/sse)

## On-Demand Generation (AI Analysis)

The AI analysis is the only operation that costs money per call, and it does not
run on a timer. It used to sweep the whole spot list - a daily AI pass in two
languages over ~780 spots - which spent almost the entire budget on spots nobody
opened. (ICM used to be the second one, a vision model reading the meteogram
image; it is now read for free from the meteo.pl API - see ForecastService.)

**Entry points** (`AggregatorService`):
- `generateAiAnalysis(wgId, language)` - one language, what the website and the Android app use
- `generateAiAnalysisInEnglishAndPolish(wgId, language)` - the call of the Android app up to 1.1.2: both
  at once, failing when either fails
- `hasValidAiAnalysis(wgId, language)` - whether a result is present and still
  inside its 24 hours
- `generateIcmForecast(wgId)` - not a paid generation any more: fetches ICM from
  the meteo.pl API unless the spot already carries it, for clients that ask by name

**Behaviour**:
- A result still inside its day is served from the cache without reaching a model,
  so a reload or a second visitor costs nothing - per language
- A press writes only the language the page (or the Android app) is set to; in a language
  with no analysis yet the page shows the button, whatever the others have
- The spot carries `aiAnalysisEn` / `aiAnalysisPl` (for the Android app up to 1.1.2) only as a pair:
  finding one, that app shows it and offers no button for the other
- Concurrent callers for the same spot share one generation (`aiAnalysisInFlight`
  holds a `.cache()`d Mono)
- `evictExpiredOnDemandData()` runs hourly; validity is also checked on read, so an
  expired result stops being served immediately rather than at the next sweep

**REST**:
- `GET /api/v1/spots/{id}/info?language=<code>` - the spot's description in one language, from
  `spot-info/<code>.json` (`SpotInfoTranslations`), English when it has none (400 unsupported
  language, 404 unknown spot)
- `POST /api/v1/spots/{id}/analysis?language=<code>` - the website and the Android app: one language (400
  when unsupported)
- `POST /api/v1/spots/{id}/analysis?lang=en|pl` - the Android app up to 1.1.2: English and Polish
- `POST /api/v1/spots/{id}/icm` - kept for the Android app's ICM button; the web
  page no longer has one, since opening a spot fetches ICM anyway

Both answer with the enriched `Spot` (404 unknown spot, 503 when nothing was
produced), so the client can re-render the card and the model dropdown from one
response.

**Frontend**: a button on the single spot page. On the desktop layout
(`isDesktopLayout()`, min-width 1005px) it is a card under the map; below it the
card renders no map, so `updateOnDemandGenerationControls()` puts the same button
into `#ondemandActions`, under the forecast model dropdown in the header (the
drawer at <=929px). Both layouts run the same three states - result in hand,
spinner, button - and sit behind a confirmation modal (`#aiGenerateModal`), since
the click is what spends the money. The modal hint
names where the result will turn up, which differs by layout
(`*ModalHintMobile`). In-flight state lives in module-level Sets in `spot.js`,
because the card is rebuilt from scratch every minute by the background refresh.

**Cost per generation on gpt-6-luna**: an analysis prompt is ~2200 input tokens
(EN) or ~2500 (PL) plus ~120 output. A press buys one language (two in the Android
app up to 1.1.2). The bill is
proportional to how many spots people open, not to the size of the spot list.

## AI Analysis Feature Details

**Status**: Experimental, disabled by default

**Language Support**:
- English summaries via `AiServiceEn`, which also writes the other website languages
- Polish summaries via `AiServicePl`

**Rationale for default-off**:
1. **Limited value**: Weather data is already clear and numeric
2. **Cost**: every generation is a paid call, even at one per spot per day

**How to enable**:
```yaml
app:
  feature:
    ai:
      forecast:
        analysis:
          enabled: true
```

**Provider**: OpenAI (gpt-6-luna) - production-ready, consistent output

## Critical Implementation Notes for AI Agents

### 1. Reactive Programming (Spring WebFlux)
This is a **fully reactive** application using Project Reactor.

**DO**:
- Use `Mono<T>` for single-value async operations
- Use `Flux<T>` for multi-value async streams
- Chain operations with `.map()`, `.flatMap()`, `.filter()`, etc.
- Use `.subscribeOn()` and `.publishOn()` to control threading
- Handle errors with `.onErrorResume()`, `.onErrorReturn()`, `.doOnError()`

**DON'T**:
- Never call `.block()` or `.blockFirst()` in service code (except for tests and Virtual Threads scopes)
- Avoid blocking I/O operations (use reactive HTTP clients)
- Don't mix blocking JDBC with reactive code
- Don't return `null` from reactive chains

**Example**:
```java
// GOOD
public Mono<Spot> getSpot(int id) {
    return spotRepository.findById(id)
        .flatMap(spot -> enrichWithForecast(spot))
        .onErrorResume(e -> Mono.empty());
}

// BAD
public Spot getSpot(int id) {
    return spotRepository.findById(id).block(); // NEVER DO THIS
}
```

### 2. In-Memory Caching
**No database** is used. All dynamic data is cached in memory.

**Implications**:
- Application state is lost on restart (this is acceptable)
- Caches are rebuilt on first request after startup
- No persistence layer for forecast or condition data
- `spots.json` and `spot-info/*.json` are the only persistent data source

**Cache Strategy**:
- Forecasts: Refreshed every 3 hours (via `@Scheduled`)
- Current conditions: Refreshed every 1 minute (via `@Scheduled`)
- Current conditions history: 12h rolling window (via `EvictingQueue`)
- ICM forecast: fetched with the other models when a spot is opened, 3h TTL
- AI analysis: generated on demand, 24h TTL, evicted hourly
  (one cache per website language; the generation time travels to the frontend as
  `aiAnalyses[code].createdAt` and is printed under the analysis)
- Location coordinates: Cached after first access
- Metrics history: Rolling window via `MetricsHistoryService`

### 3. Java 25 Preview Features
Preview features are **enabled** in this project.

**Compiler Configuration**:
```gradle
tasks.withType(JavaCompile) {
    options.compilerArgs += ["--enable-preview"]
}
```

**Usage**:
- Pattern matching for switch expressions
- Record patterns
- String templates (if available)

**Testing**:
```gradle
tasks.withType(Test) {
    jvmArgs += ["--enable-preview"]
}
```

### 4. External API Dependencies
This application relies on **third-party APIs** that may fail, change, or rate-limit.

**Handling Strategy**:
- Graceful degradation: Return empty data instead of failing
- Timeout configuration: All HTTP calls have timeouts
- Error logging: Log external API failures but don't crash
- Fallback data: Use cached data if fetch fails

**Example**:
```java
// Fetch with fallback to cache
public Mono<List<Forecast>> getForecast(int spotId) {
    return fetchFromWindguru(spotId)
        .timeout(Duration.ofSeconds(10))
        .onErrorResume(e -> {
            log.warn("Failed to fetch forecast, using cache", e);
            return Mono.justOrEmpty(forecastCache.get(spotId));
        });
}
```

### 5. Scheduled Tasks
Data fetching is **automated** via Spring's `@Scheduled` annotation.

**Schedules**:
- Forecasts: `@Scheduled(fixedRate = 10800000)` // 3 hours
- Current conditions: `@Scheduled(fixedRate = 60000)` // 1 minute
- Expired on-demand data: `@Scheduled(fixedRate = 3600000)` // 1 hour

**Important**:
- Frontend shows cached data (not real-time WebSocket)
- Users must refresh page to see new data
- Scheduled tasks run in background threads
- Nothing scheduled calls an LLM: the AI analysis is generated only from its
  endpoint

### 6. Cardinal Direction Mapping
Wind directions are converted from degrees (0-360) to cardinal directions (N, NE, E, etc.).

**Mapping** (`WeatherForecastMapper.java`):
- 0° or 360° → N (North)
- 45° → NE (Northeast)
- 90° → E (East)
- 135° → SE (Southeast)
- 180° → S (South)
- 225° → SW (Southwest)
- 270° → W (West)
- 315° → NW (Northwest)

**Tolerance**: ±22.5° around each cardinal direction

### 7. Immutable Data Models
All models use Java **records** (immutable by default).

**Implications**:
- Cannot modify spot data after creation
- Must create new instances for updates
- Thread-safe by design
- No setters available

**Example**:
```java
// GOOD
Spot updatedSpot = new Spot(
    spot.id(),
    spot.wgId(),
    spot.name(),
    spot.country(),
    spot.windguruUrl(),
    newForecast,  // updated field
    spot.currentConditions(),
    spot.aiAnalysis(),
    spot.spotInfo()
);

// BAD
spot.setForecast(newForecast);  // Doesn't exist, won't compile
```

### 8. Testing Best Practices
When writing or modifying tests:

**Structure**:
```java
@Test
void shouldMeetExpectationWhenActionAndGivenScenario() {
    // Given (arrange)
    Spot spot = createTestSpot();

    // When (act)
    Mono<Spot> result = service.enrichSpot(spot);

    // Then (assert)
    StepVerifier.create(result)
        .assertNext(enriched -> {
            assertThat(enriched.forecast()).isNotEmpty();
            assertThat(enriched.currentConditions()).isNotNull();
        })
        .verifyComplete();
}
```

**Reactive Testing**:
Use `StepVerifier` from `reactor-test` for testing reactive types.

**HTTP Mocking**:
Use `MockWebServer` from OkHttp for mocking external API calls.

### 9. Metrics & Monitoring
The application includes comprehensive metrics collection:

**Prometheus Metrics**:
- Available at `/actuator/prometheus`
- Standard Spring Boot actuator metrics
- Custom application metrics

**Custom Metrics Classes**:
- `AggregatorServiceMetrics` - tracks forecast/conditions/AI fetch operations
- `SpotsControllerMetrics` - tracks API request counts
- `HttpClientMetricsEventListener` - tracks outgoing HTTP requests

**Metrics API**:
- `GET /api/v1/metrics` - full metrics snapshot
- `GET /api/v1/metrics/history` - historical metrics data
- `MetricsHistoryService` - maintains rolling window of metrics snapshots

**Logs**:
- Console only (`logback-spring.xml`), read with `docker logs` on the server
- The web app has no logs page or endpoint, so they cannot be viewed from a browser

**Health History**:
- `HealthHistoryService` - tracks health check results
- 90 data points (rolling window, 1-minute intervals)
- Provides uptime percentage and average latency statistics

**No Password**:
- Nothing in the app is password-protected: `SecurityConfig` disables HTTP Basic and
  form login, and `Application` excludes `ReactiveUserDetailsServiceAutoConfiguration`
  so Spring Boot does not generate a default user either

### 10. Session Cookie Authentication
All `/api/v1/**` endpoints (except `/api/v1/health` and `/api/v1/session`) require a valid
`SESSION` cookie.

**How It Works**:
- `SessionAuthenticationFilter` (a `WebFilter`) runs before Spring Security authentication
- Page visits (non-API paths) automatically create and initialize a session → browser gets `SESSION` cookie
- API requests check for valid initialized session → 401 if missing
- `GET /api/v1/session` is the exception under `/api/v1/`: it is treated as a page visit,
  so it hands out a cookie (204 + `Set-Cookie`) instead of demanding one. It exists for
  clients with no page to load - a native app or a script - which would otherwise have to
  fetch the index HTML just to read the header off it. A caller already holding a fresh
  token gets no `Set-Cookie` and keeps the one it has

**Exempt Paths** (no session required):
- `/api/v1/health` - monitoring/uptime checks
- `/actuator/**` - Prometheus scraping
- Static assets (`.js`, `.css`, `.png`, `.ico`, `.svg`, `.webp`, `.woff2`, `.txt`, `.xml`, `.webmanifest`, `.html`, `.json`, `/assets/`, `/images/`)

**Cookie Configuration** (`SessionTokenService` / `SessionAuthenticationFilter`):
- Name: `SESSION`
- Max age: 24 hours (configurable via `app.session.max-age-seconds`)
- httpOnly: true
- sameSite: Lax
- path: /

**Single Layer**:
- The session cookie (enforced by `SessionAuthenticationFilter`) is the only gate;
  there is no HTTP Basic or any other login on top of it

### 11. Cache Busting
Style, script and image updates reach users right after a deployment, instead of waiting for the
Cloudflare edge cache (or a browser cache) to expire.

**Fingerprinted URLs**:
- `build.ts` emits CSS, JS and the logo as `/assets/<name>.<hash>.<ext>` and rewrites the HTML references
- `AggregatorService.loadSpotPhotoPath` appends `?v=<content hash>` to `/images/spots/<wgId>.<ext>`
- the root `/logo.png` copy stays for absolute URLs used outside the app (`og:image`, social cards)

**Cache Headers** (`CacheControlFilter`, a `WebFilter` with `HIGHEST_PRECEDENCE`):
| Response | Cache-Control |
|---|---|
| `/assets/**`, any URL with `?v=` | `public, max-age=31536000, immutable` |
| unversioned images, root static files | `public, max-age=300, must-revalidate` |
| HTML (by content type) | `no-cache, must-revalidate` |
| `/api/**`, `/actuator/**`, `/mcp/**`, `/llms/**` | `no-store` |

Headers are applied in `beforeCommit`, and a `Cache-Control` already set by a handler wins.
Always-fresh HTML is the key part: without it, browsers keep requesting the old asset URLs.

**Deploy-time Purge**:
- `deployment.sh` purges the Cloudflare cache after the blue/green swap completes
- requires `CLOUDFLARE_ZONE_ID` and `CLOUDFLARE_API_TOKEN` in `.env` (Zone → Cache Purge permission)
- skipped with a log message when the variables are missing
- Cloudflare *Browser Cache TTL* must be set to *Respect Existing Headers*

## Adding New Kite Spots

**Automated Method (Recommended)**:
Use the specialized `kite-spot-creator` agent available in `.claude/agents/kite-spot-creator.md`. This agent automates the entire process of researching, validating, and generating properly formatted spot entries with translations.

To use the agent, simply ask Claude to add a new kite spot:
- "Add [location name] as a new kite spot"
- "I want to add [spot name] to the spots list"

The agent will handle research, URL validation, coordinate lookup, and JSON generation automatically.

**Manual Method**:
When adding a new kite spot manually, follow this workflow:

**Workflow**:
1. **Research the spot**:
   - Search windguru.cz for the actual station ID (e.g., windguru.cz/12345)
   - Find coordinates on Google Maps (exact launch area)
   - Research local conditions (wind directions, water type, hazards)
   - Look up typical water temperature range for the region
2. **Generate JSON**:
   - Follow the exact schema structure from existing spots in `src/main/resources/spots.json`
   - Fill all required fields (no empty strings except for optional URLs)
   - Write the description in every language in `src/main/resources/spot-info/<code>.json`
3. **Validate**:
   - Ensure all URLs are real and accessible
   - Verify Windguru URL points to a real station
   - Check coordinates are correct
   - Validate JSON syntax
4. **Add to spots.json**:
   - Open `src/main/resources/spots.json`
   - Append the new spot to the JSON array
   - Ensure proper JSON formatting (commas, brackets)
5. **Test**:
   - Run `./gradlew bootRun`
   - Open http://localhost:8080
   - Verify the new spot appears with forecast data

**Critical Requirements**:
- **Real Windguru URLs**: Don't invent IDs - search windguru.cz to find actual stations
- **Accurate coordinates**: locationUrl must point to the launch area (not city center)
- **Complete translations**: Always include the description in all 18 languages in `src/main/resources/spot-info/<code>.json` under the spot's `wgId`
  (`SpotInfoTranslationsTest` fails when one is missing)
- **Valid JSON**: Test with `cat spots.json | jq .` before running
- **Realistic data**: Water temp, best wind directions, and hazards must be accurate

**JSON Schema Reference**:
```json
{
  "name": "Spot Name",
  "country": "Country Name",
  "windguruUrl": "https://www.windguru.cz/[ID]",
  "windfinderUrl": "https://www.windfinder.com/forecast/[spot-name]",
  "icmUrl": "",
  "webcamUrl": "",
  "locationUrl": "https://maps.app.goo.gl/[shortcode]"
}
```

The description goes to `src/main/resources/spot-info/<code>.json`, here `en.json`; the other
languages have the same fields translated (`bestWind` and `waterTemp` stay the same):
```json
{
  "[wgId]": {
    "type": "Lagoon/Beach/Bay/etc.",
    "bestWind": "N, NE, E, SE, S, SW, W, NW",
    "waterTemp": "XX-XX°C",
    "experience": "Beginner/Intermediate/Advanced",
    "launch": "Sandy Beach/etc.",
    "hazards": "Rocks/Currents/etc.",
    "season": "Month-Month",
    "description": "2-3 sentence description."
  }
}
```

**Common Translation Examples**:
- "Lagoon" → "Laguna"
- "Beginner" → "Początkujący"
- "Intermediate" → "Średniozaawansowany"
- "Advanced" → "Zaawansowany"
- "Sandy Beach" → "Plaża piaszczysta"
- "Rocky Shore" → "Skaliste wybrzeże"
- "May-September" → "Maj-Wrzesień"

## Android App

- Location: `android/` - a separate Gradle build (Kotlin 2.4, AGP 9, Compose, Navigation 3, Hilt,
  Room, MapLibre, WorkManager, Glance). Spec: `android/SPEC.md`; developer notes and module map:
  `android/README.md`
- Consumes the public API only (`/api/v1/session`, `/spots`, `/spots/{id}[/{model}]`, `/forecast/{id}`,
  `/wind`, `/status`, `/status/forecast`, `/sponsors`, and the paid AI analysis POST behind a confirmation).
  Sends `X-Client: varun-android/<version>`. Changing these response shapes affects the app: its
  DTOs tolerate missing/extra fields, but renamed fields silently become absent
- Web domain rules are ported to `android/core/domain` and must stay in sync with
  `src/frontend/js/common/{weather,date,calculator,map}.js` (wind classes, 60 min staleness,
  windy days, calculator - golden-tested against calculator.js, wind field maths)
- Commands (from `android/`): `./gradlew test lintDebug assembleRelease`
- CI: `.github/workflows/android.yml` (runs on `android/**` changes; `android-v*` tags upload a
  signed AAB to the Play production track). The backend `ci.yml` ignores `android/**`
- App Links are verified through `/.well-known/assetlinks.json` (source `src/frontend/assets/assetlinks.json`, copied by `build.ts`; fingerprints from Play Console → Grow users → Deep links)

## Command-Line Client (CLI)

- Location: `cli/` - a Rust crate (edition 2024, toolchain pinned in `cli/rust-toolchain.toml`),
  package `varun-cli`, binary `varun`. Spec: `cli/SPEC.md`; usage and developer notes: `cli/README.md`
- Gives a terminal the MCP server's answers: `spots`, `spot`, `search`, `countries`, `country`,
  `wind`, `windy`, `status` mirror the MCP tools (same defaults, limits and not-found wording), plus
  `now`, `fav`, `open`, `config`, `completions` and `--watch`. Never calls the paid AI analysis
- Consumes the public API only (`/api/v1/session`, `/spots`, `/spots/{id}[/{model}]`, `/forecast/{id}`,
  `/wind?hours=N`, `/status`, `/status/forecast`, `/api/v1/health`, `/llms/*.md`). Sends
  `X-Client: varun-cli/<version>`. Its DTOs tolerate missing/extra fields, but renamed fields
  silently become absent
- `--format md` prints the `/llms` documents verbatim; the other formats compute client-side with a
  Rust port of `LlmController` (`cli/src/domain/`, `cli/src/render/md.rs`). `cli/tests/parity.rs`
  holds that port to the server's output byte for byte, over fixtures captured by
  `cli/tests/fixtures/capture.sh` - a change to `LlmController`'s renderers or constants needs the
  fixtures recaptured and the CLI changed with it
- Wind classes and the 60 min staleness rule must stay in sync with `src/frontend/js/common/{weather,date}.js`
- Commands (from `cli/`): `cargo test`, `cargo clippy --all-targets -- -D warnings`, `cargo fmt`,
  `cargo llvm-cov`, `cargo deny check`
- CI: `.github/workflows/cli.yml` (runs on `cli/**` changes; `cli-v*` tags publish a GitHub Release
  with Linux x86_64/arm64 musl and macOS arm64 archives, not marked latest). The backend `ci.yml`
  ignores `cli/**`
- Installed with `curl -fsSL https://varun.surf/cli/install.sh | sh`. The script's source is
  `src/frontend/assets/cli/install.sh` (copied by `build.ts`, so it ships with a backend deploy,
  not with a CLI release); `WebConfig` serves it as `text/plain`, `CacheControlFilter` revalidates
  `/cli/`, and `SessionAuthenticationFilter` treats `.sh` as a static asset (no cookie)

## Related Documentation

For comprehensive project documentation, refer to these additional files:

- **README.md**: User-facing project description, feature list, build instructions, Docker commands, deployment guide, monitoring setup, and CI/CD workflows
- **docs/BACKEND.md**: Detailed backend architecture with ASCII diagrams, request/update flow, data model specifications, external integrations, multi-language support, caching strategy, concurrency patterns (Java 25 StructuredTaskScope), and complete API endpoint reference
- **docs/FRONTEND.md**: Complete frontend architecture documentation including tech stack, project structure, component architecture (spot cards, weather tables, modals, Windguru view), routing strategy, state management (localStorage/sessionStorage), styling patterns (CSS variables, grid/flexbox), i18n implementation, data flow diagrams, performance optimizations, error handling, browser compatibility, build process, and accessibility guidelines
- **CLAUDE.md**: AI assistant context specifically optimized for Claude Code, with project overview, key components, important implementation notes, and agent-specific guidelines (alternative format to this file)

**When to reference each document:**
- **README.md** - Start here for project overview, getting started, building, running, deploying, and feature list
- **docs/BACKEND.md** - For deep understanding of backend system architecture, data flow, service interactions, Java 25 concurrency model, caching strategy, and external API integrations
- **docs/FRONTEND.md** - For frontend development work including UI components, JavaScript architecture, styling, client-side routing, state management, and build process
- **CLAUDE.md** - For Claude AI assistant context (condensed version of this file)

**Recommended reading order for new AI agents:**
1. Start with **AGENTS.md** (this file) or **CLAUDE.md** for high-level context
2. Reference **docs/BACKEND.md** when working on backend services, data models, or API endpoints
3. Reference **docs/FRONTEND.md** when working on UI, JavaScript, CSS, or client-side features
4. Reference **README.md** for build commands, deployment, or user-facing features

## Project Maintenance

**Owner**: @pwittchen
**License**: Check repository for license information
**Issues**: Report bugs and feature requests via GitHub Issues
**Contributing**: This is a personal project; PRs welcome but not actively solicited

## Quick Reference

### Common Tasks

**Add a new weather station provider**:
1. Create new strategy class implementing `CurrentConditionsStrategy`
2. Add station URLs to `spots.json`
3. Register strategy in `CurrentConditionsService`
4. Add unit tests for new strategy

**Add a new kite spot**:
1. Follow the schema from existing spots in `src/main/resources/spots.json`
2. Research the spot details (see "Adding New Kite Spots" section)
3. Add generated JSON to `src/main/resources/spots.json` and the descriptions to `spot-info/<code>.json`
4. Restart application and test

**Enable AI analysis**:
1. Set `app.feature.ai.forecast.analysis.enabled: true` in `application.yml`
2. Set `OPENAI_API_KEY` environment variable

**Access metrics**:
1. Call `GET /api/v1/metrics` with the session cookie
2. View Prometheus metrics at `/actuator/prometheus`
3. Check `/api/v1/metrics/history` for historical data

**Modify forecast parsing**:
1. Update regex patterns in `ForecastService.java`
2. Test against real Windguru export data
3. Add unit tests with sample data

**Change refresh intervals**:
1. Update `@Scheduled` annotations in `AggregatorService.java`
2. Values are in milliseconds (60000 = 1 minute)
3. Consider API rate limits

### Debugging Tips

**View logs**:
```bash
# Local
./gradlew bootRun

# Docker
docker logs <container_id>
```

**Test API endpoints** (session cookie required):
```bash
# Get session cookie first (visit any page)
curl -c cookies.txt http://localhost:8080/

# Get all spots (with session)
curl -b cookies.txt http://localhost:8080/api/v1/spots

# Get single spot (with session)
curl -b cookies.txt http://localhost:8080/api/v1/spots/1

# Without session → 401
curl http://localhost:8080/api/v1/spots

# Health check (no session needed)
curl http://localhost:8080/api/v1/health
```

**Check cache state**:
Add debug logging in `AggregatorService.java` to inspect cache contents.

**Test external API calls**:
Use unit tests with `MockWebServer` to simulate API responses.

**View metrics** (session cookie required):
```bash
# Get session cookie first (visit any page)
curl -c cookies.txt http://localhost:8080/

# Application status (with session)
curl -b cookies.txt http://localhost:8080/api/v1/status

# Full metrics (session only)
curl -b cookies.txt http://localhost:8080/api/v1/metrics

# Prometheus metrics (no session needed - actuator exempt)
curl http://localhost:8080/actuator/prometheus
```


---

**Note**: This documentation is optimized for AI coding assistants (GitHub Copilot, OpenAI Codex, Cursor, etc.). It provides structured context for code generation, refactoring, and debugging tasks.
