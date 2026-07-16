## 3.1.8

### Bug Fixes
  * Normalized QWeather CO pollutant units across `mg/m3`, `μg/m3`, `ppm`, and `ppb` to avoid incorrect WeatherKit pollution values.
  * Fixed QWeather rain condition downgrades by refining current, hourly, and daily rain condition codes with measured precipitation amounts.
  * Aligned OpenWeather rain condition labels with measured precipitation intensity so low-rate rain is not shown as moderate rain only because of the provider weather code.
  * Fixed next-hour precipitation chart scaling so visible light rain is not flattened below the Weather app's light-rain band, and made next-hour rain/snow summary matching case-insensitive.
  * Reduced QWeather injected weather data expiry times and fixed reported-time handling so refreshed provider data can be picked up sooner.
  * Fixed AQI replacement scope parsing when client settings provide a single string value such as `CN` or `.*`.
  * Improved forced US/CN AQI standard fallback by continuing to pollutant-capable providers when the selected AQI source returns only an index.
  * Added a QWeather AQI fallback to `v7/air/now` when the newer `airquality/v1` current endpoint is unavailable.
  * Fixed mixed-case WeatherKit country headers so both `GeoCountryCode` and `geocountrycode` are virtualized consistently for next-hour precipitation in regions such as Hong Kong.
  * Fixed generated Stash/Egern YAML script arguments so full-version provider settings are passed to request and response scripts instead of falling back to defaults.
  * Preferred QWeather's `us-epa`/`us-epa-nc` AQI index when `AirQuality.Standard` is set to `US`, preventing the display from falling back to the China AQI scale when QWeather returns multiple scales.

## 3.1.7

### New Features
  * Added AQI replacement support for WeatherKit air-quality responses.
  * Added configurable AQI provider selection with `IQAir`, `QWeather`, and `WAQI` support.
  * Added an AQI standard selector: provider default, US AQI (EPA NowCast), or China AQI (HJ 633-2012).
  * Added an AQI provider request timeout setting. The default is 1500 ms per third-party AQI source.
  * Added fallback chaining for AQI replacement; the default fallback order is `QWeather` then `WAQI`.
  * When the primary AQI source is available but lacks pollutant concentrations, the response can supplement pollutants from the fallback chain while keeping the primary AQI index.
  * Added IQAir and WAQI API settings to generated modules and BoxJs settings.
  * Weather data replacement is now disabled by default so AQI-only setups do not trigger full OpenWeather/QWeather weather replacement.

### Bug Fixes
  * Added a local `airQualityScale` request handler to prevent Apple Weather AQI scale requests from passing through to 404 responses in unsupported regions.
  * Added `airQualityScale` request script rules to generated Loon, Quantumult X, Surge, and Stash modules.
  * Reduced WeatherKit response-script pressure by processing replacement datasets sequentially and lazily creating third-party provider clients only when needed.
  * Reduced AQI loading time by avoiding extra pollutant fallback requests when Provider Default AQI is selected, and by using the one-request WAQI nearest-station flow when no WAQI token is configured.
  * Added a temporary response logger for WeatherKit severe weather notification channel JSON to diagnose next-hour precipitation notification support.
  * Added short-lived AQI provider caching, an optional pollutant-source selector, pollutant unit guards, and stricter next-hour fallback validation.
  * Fixed empty AQI health recommendations and preserved or supplemented pollutant details when third-party AQI sources return only an index.
  * Busted stale Weather app AQI scale caches, disabled local AQI scale caching, and raised the default third-party AQI timeout to 3000 ms for more reliable QWeather pollutant fallback.
  * Improved Auto pollutant fallback by widening QWeather pollutant code/unit parsing, falling back to QWeather v7 air data when the v1 air-quality API has no usable pollutants, and resetting the runtime AQI cache key.

## 3.1.6

### 🛠️ Bug Fixes
  * Overwrote 3.1.6 with a Weather/Next-Hour focused build based on 3.1.5.
  * Removed AQI, pollutant, and iRingo built-in AQI algorithm controls from generated modules; WeatherKit air quality is left untouched.
  * Added selectable OpenWeather fallback providers for Weather and Next-Hour Precipitation Intensity: WeatherKit or QWeather.
  * Kept only OpenWeather and QWeather API settings in generated modules.

## 3.1.5

### 🔄 Other Changes
  * Removed explicit AI-assistant attribution comments from source files.
  * Translated plugin UI fields, generated TypeScript settings documentation, comments, provider display labels, module metadata, and developer-facing log messages to English where practical.
  * Kept compatibility-only Chinese provider and weather-condition matches by converting them to Unicode escape sequences, preserving behavior while keeping source files readable for English-speaking developers.

## 3.1.3

### 🛠️ Bug Fixes
  * Reverted the 3.1.2 forced `US` rewrite for `weather-map2.apple.com` map tile requests to avoid `401` responses for the Air Quality map overlay.
  * Added WeatherKit main request rewriting: when `forecastNextHour` is requested and the `[Next-Hour Precipitation Intensity]` provider is not `WeatherKit`, the request country is temporarily virtualized as `US` to try to trigger the Weather app's next-hour precipitation path.
  * The WeatherKit response injection stage now reads the original country so next-hour country virtualization does not affect weather or air-quality replacement decisions.
  * Extended next-hour `US` virtualization to WeatherKit availability requests, and also rewrites `GeoCountryCode`, locale country, and Apple StoreFront to improve the chance of showing the next-hour module on the Weather app home screen.
  * Fixed availability responses to return the correct data sets by API version: `v1` uses `minuteForecast`, while `v2/v3` use `forecastNextHour`.

## 3.1.2

### 🛠️ Bug Fixes
  * Fixed Weather app Air Quality map handling by adding a local request rewrite for `weather-map2.apple.com` map tile requests and normalizing the map tile region header to `US`, avoiding unavailable Air Quality layers in some regions.
  * Removed `providerLogo` injection from WeatherKit responses to prevent the footer provider area from trying to display custom source icons.
  * Added per-response caching for IQAir current air-quality requests to reduce empty results caused by repeated requests in the same WeatherKit response cycle.

### 🆕 New Features
  * Added a new cloud-function-based `WeatherKit (Rewrite)` module, with rewrite configurations for `Loon`, `Surge`, `Stash`, and `Shadowrocket`.

### 🛠️ Bug Fixes
  * Fixed a null access issue in QWeather `YesterdayAirQuality` when `locationInfo` is empty, preventing failures in special location cases such as Hong Kong and Macau.
  * Fixed the rule interception scope, added `IP-ASN 6185`, and unified `QUIC` rejection expressions to reduce unexpected direct connections.
  * Fixed duplicate weather provider settings logic.

### 🔣 Dependencies
  * Added runtime dependencies: `hono`, `node-fetch`, and `fetch-cookie`.
  * Updated development and base dependencies: `@rspack/cli` and `@rspack/core` to `^1.7.7`, and `@nsnanocat/util` to `^2.2.3`.

### ‼️ Breaking Changes
  * none

### 🔄 Other Changes
  * Added a `Hono`-based cloud-function forwarding entry for the new Rewrite version, with deployment support for `Vercel` and `Cloudflare Workers`.
  * Added a workers build pipeline with `arguments-builder.workers.config.ts` and `build:args:workers` to generate proxy module artifacts for each platform.
  * Unified project structure: moved the `Hono` entry to `src/Hono.js`, split request/response handling into `src/process/Request*.mjs` and `src/process/Response*.mjs`, and normalized module suffixes and naming.
  * Added and unified workers templates and module naming, with the `(Rewrite)` suffix to improve version distinction.
  * Updated `wrangler` observability configuration and added `.idea` to `.gitignore`.
