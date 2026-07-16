import { Console, fetch, time } from "@nsnanocat/util";
import AirQuality from "../class/AirQuality.mjs";
import ForecastNextHour from "./ForecastNextHour.mjs";
import Weather from "./Weather.mjs";

export default class QWeather {
    constructor(parameters, token, host, airQualityTimeout) {
        this.Name = "QWeather";
        this.Version = "5.1.0";
        Console.log(`🟧 ${this.Name} v${this.Version}`);
        this.endpoint = QWeather.#NormalizeEndpoint(host || "devapi.qweather.com");
        this.headers = { "X-QW-Api-Key": token };
        this.version = parameters.version;
        this.language = parameters.language;
        this.latitude = parameters.latitude;
        this.longitude = parameters.longitude;
        this.country = parameters.country;
        this.airQualityTimeout = airQualityTimeout;
    }

    #cache = {
        airQualityCurrent: {},
    };

    static #TTL = {
        currentWeather: 10 * 60,
        airQuality: 10 * 60,
        minutely: 5 * 60,
        hourly: 20 * 60,
        daily: 60 * 60,
    };

    #Config = {
        Pollutants: {
            co: "CO",
            no: "NO",
            no2: "NO2",
            so2: "SO2",
            o3: "OZONE",
            nox: "NOX",
            pm25: "PM2_5",
            pm2_5: "PM2_5",
            "pm2.5": "PM2_5",
            pm2p5: "PM2_5",
            pm10: "PM10",
            other: "NOT_AVAILABLE",
            na: "NOT_AVAILABLE",
            undefined: "NOT_AVAILABLE",
            null: "NOT_AVAILABLE",
        },
        Units: {
            ugm3: "MICROGRAMS_PER_CUBIC_METER",
            "ug/m3": "MICROGRAMS_PER_CUBIC_METER",
            "ug/m^3": "MICROGRAMS_PER_CUBIC_METER",
            "\u00b5g/m3": "MICROGRAMS_PER_CUBIC_METER",
            "\u00b5g/m^3": "MICROGRAMS_PER_CUBIC_METER",
            "\u03bcg/m3": "MICROGRAMS_PER_CUBIC_METER",
            "\u03bcg/m^3": "MICROGRAMS_PER_CUBIC_METER",
            mgm3: "MILLIGRAMS_PER_CUBIC_METER",
            "mg/m3": "MILLIGRAMS_PER_CUBIC_METER",
            "mg/m^3": "MILLIGRAMS_PER_CUBIC_METER",
            ppb: "PARTS_PER_BILLION",
            ppm: "PARTS_PER_MILLION",
        },
        Availability: {
            Minutely: ["CN", "HK", "MO"],
            AirQuality: ["AD", "BE", "BG", "CA", "CN", "HR", "CZ", "DK", "FI", "FR", "DE", "GI", "GR", "HK", "HU", "IE", "JP", "KR", "LV", "LT", "MO", "MT", "NL", "MK", "NO", "PL", "PT", "RO", "RS", "SG", "SK", "SI", "ES", "SE", "CH", "TW", "TH", "GB", "US"],
        },
    };

    static #NormalizeEndpoint(host = "devapi.qweather.com") {
        const endpoint = /^https?:\/\//i.test(host) ? host : `https://${host}`;
        return endpoint.replace(/\/+$/, "");
    }

    static #ToUnixTime(value, fallback = Math.trunc(Date.now() / 1000)) {
        const timestamp = Math.trunc(new Date(value).getTime() / 1000);
        return Number.isFinite(timestamp) && timestamp > 0 ? timestamp : fallback;
    }

    static #Number(value, fallback = undefined) {
        const number = Number.parseFloat(value);
        if (Number.isFinite(number)) return number;
        const fallbackNumber = Number.parseFloat(fallback);
        return Number.isFinite(fallbackNumber) ? fallbackNumber : undefined;
    }

    static async GetLocationsGrid(qweatherCache, setCache) {
        Console.info("☑️ GetLocationsGrid");
        const locationsGrid = qweatherCache?.locationsGrid;
        // cache within 30 days
        if (locationsGrid?.lastUpdated && locationsGrid.lastUpdated + 30 * 24 * 60 * 60 * 1000 > Date.now()) {
            Console.info("✅ GetLocationsGrid", "Cache found!");
            return locationsGrid.data;
        } else {
            Console.info("⚠️ GetLocationsGrid", "Cache not found or stale, fetching...");
            const response = await fetch({
                headers: locationsGrid?.etag ? { "If-None-Match": locationsGrid?.etag } : undefined,
                url: "https://raw.githubusercontent.com/NSRingo/QWeather-Location-Grid/refs/heads/main/data/qweather-china-city-list-grid.json",
            });

            if (response.status === 304) {
                Console.info("✅ GetLocationsGrid", "Cache not modified");
                setCache({ ...qweatherCache, locationsGrid: { ...locationsGrid, lastUpdated: Date.now() } });
                return locationsGrid.data;
            }

            const newLocationsGrid = JSON.parse(response.body);
            setCache({
                ...qweatherCache,
                locationsGrid: { etag: response.headers.ETag, lastUpdated: Date.now(), data: newLocationsGrid },
            });
            Console.info("✅ GetLocationsGrid");
            return newLocationsGrid;
        }
    }

    static GetLocationInfo(locationsGrid, latitude, longitude) {
        Console.info("☑️ GetLocationInfo");

        const { gridSize, grid } = locationsGrid;

        // Haversine distance calculation.
        const distance = (lat1, lng1, lat2, lng2) => {
            const R = 6371; // Earth radius in kilometers.
            const dLat = ((lat2 - lat1) * Math.PI) / 180;
            const dLng = ((lng2 - lng1) * Math.PI) / 180;
            const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
            return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        };

        const getNearbyGridKeys = (lat, lng, radius = 2) => {
            const centerX = Math.floor(lng / gridSize);
            const centerY = Math.floor(lat / gridSize);
            const keys = [];

            for (let dx = -radius; dx <= radius; dx++) {
                for (let dy = -radius; dy <= radius; dy++) {
                    keys.push(`${centerX + dx},${centerY + dy}`);
                }
            }

            return keys;
        };

        const findNearestFast = (lat, lng) => {
            const keys = getNearbyGridKeys(lat, lng, 2);
            let nearest = null;
            let minDist = Number.POSITIVE_INFINITY;

            for (const key of keys) {
                const locations = grid[key];
                if (!locations) continue;

                for (const loc of locations) {
                    const dist = distance(lat, lng, loc.latitude, loc.longitude);
                    if (dist < minDist) {
                        minDist = dist;
                        nearest = loc;
                    }
                }
            }

            return nearest;
        };

        const nearest = findNearestFast(latitude, longitude);
        Console.info("✅ GetLocationInfo");
        return nearest;
    }

    async GeoAPI(path = "city/lookup") {
        Console.info("☑️ GeoAPI");
        const request = {
            url: `${this.endpoint}/geo/v2/${path}?location=${this.longitude},${this.latitude}`,
            headers: this.headers,
        };
        let metadata;
        try {
            const body = await fetch(request).then(response => JSON.parse(response?.body ?? "{}"));
            switch (body?.code) {
                case "200":
                    metadata = {
                        attributionUrl: body?.location?.[0]?.fxLink,
                        latitude: body?.location?.[0]?.lat,
                        longitude: body?.location?.[0]?.lon,
                        providerName: "QWeather",
                        locationID: body?.location?.[0]?.id,
                    };
                    break;
                default:
                    throw Error(body?.code);
            }
        } catch (error) {
            Console.error(`GeoAPI: ${error}`);
        } finally {
            Console.debug(`metadata: ${JSON.stringify(metadata, null, 2)}`);
            Console.info("✅ GeoAPI");
        }
        return metadata;
    }

    async WeatherNow() {
        Console.info("☑️ WeatherNow");
        const request = {
            url: `${this.endpoint}/v7/weather/now?location=${this.longitude},${this.latitude}`,
            headers: this.headers,
        };
        let currentWeather;
        try {
            const body = await fetch(request).then(response => JSON.parse(response?.body ?? "{}"));
            switch (body?.code) {
                case "200": {
                    const timeStamp = Math.trunc(Date.now() / 1000);
                    const precipitationIntensity = QWeather.#Number(body?.now?.precip, 0);
                    const conditionCode = Weather.RefineRainConditionByPrecipitation(Weather.ConvertWeatherCode(body?.now?.text), precipitationIntensity);
                    currentWeather = {
                        metadata: {
                            attributionUrl: body?.fxLink,
                            expireTime: timeStamp + QWeather.#TTL.currentWeather,
                            language: "zh-CN", // `${this.language}-${this.country}`,
                            latitude: this.latitude,
                            longitude: this.longitude,
                            providerName: "QWeather",
                            readTime: timeStamp,
                            reportedTime: QWeather.#ToUnixTime(body?.now?.obsTime ?? body?.updateTime, timeStamp),
                            temporarilyUnavailable: false,
                            sourceType: "STATION",
                        },
                        cloudCover: Number.parseInt(body?.now?.cloud, 10),
                        conditionCode,
                        humidity: Number.parseInt(body?.now?.humidity, 10),
                        perceivedPrecipitationIntensity: precipitationIntensity,
                        precipitationAmount1h: precipitationIntensity,
                        precipitationIntensity,
                        pressure: Number.parseFloat(body?.now?.pressure),
                        temperature: Number.parseFloat(body?.now?.temp),
                        temperatureApparent: Number.parseFloat(body?.now?.feelsLike),
                        temperatureDewPoint: Number.parseFloat(body?.now?.dew),
                        visibility: Number.parseFloat(body?.now?.vis) * 1000,
                        windDirection: Number.parseInt(body?.now?.wind360, 10),
                        windSpeed: Number.parseFloat(body?.now?.windSpeed),
                    };
                    break;
                }
                case "204":
                case "400":
                case "401":
                case "402":
                case "403":
                case "404":
                case "429":
                case "500":
                case undefined:
                    throw Error(body?.code);
            }
        } catch (error) {
            Console.error(`WeatherNow: ${error}`);
        } finally {
            //Console.debug(`currentWeather: ${JSON.stringify(currentWeather, null, 2)}`);
            Console.info("✅ WeatherNow");
        }
        return currentWeather;
    }

    async AirNow() {
        Console.info("☑️ AirNow");
        const request = {
            url: `${this.endpoint}/v7/air/now?location=${this.longitude},${this.latitude}`,
            headers: this.headers,
            timeout: this.airQualityTimeout,
        };
        let airQuality;
        try {
            const body = await fetch(request).then(response => JSON.parse(response?.body ?? "{}"));
            switch (body?.code) {
                case "200": {
                    const timeStamp = Math.trunc(Date.now() / 1000);
                    airQuality = {
                        metadata: {
                            attributionUrl: body?.fxLink,
                            expireTime: timeStamp + QWeather.#TTL.airQuality,
                            language: "zh-CN", // `${this.language}-${this.country}`,
                            latitude: this.latitude,
                            longitude: this.longitude,
                            providerName: "QWeather",
                            readTime: timeStamp,
                            reportedTime: QWeather.#ToUnixTime(body?.now?.pubTime ?? body?.updateTime, timeStamp),
                            temporarilyUnavailable: false,
                            sourceType: "STATION",
                        },
                        categoryIndex: Number.parseInt(body?.now?.level, 10),
                        index: Number.parseInt(body?.now?.aqi, 10),
                        isSignificant: false,
                        pollutants: this.#CreatePollutantsV7(body?.now),
                        previousDayComparison: AirQuality.Config.CompareCategoryIndexes.UNKNOWN,
                        primaryPollutant: this.#Config.Pollutants[body?.now?.primary] || "NOT_AVAILABLE",
                        scale: "HJ6332012",
                    };
                    if (body?.refer?.sources?.[0]) airQuality.metadata.providerName += `\nSource: ${body?.refer?.sources?.[0]}`;
                    break;
                }
                case "204":
                case "400":
                case "401":
                case "402":
                case "403":
                case "404":
                case "429":
                case "500":
                case undefined:
                    throw Error(body?.code);
            }
        } catch (error) {
            Console.error(`AirNow: ${error}`);
        } finally {
            //Console.debug(`airQuality: ${JSON.stringify(airQuality, null, 2)}`);
            Console.info("✅ AirNow");
        }
        return airQuality;
    }

    async #AirQualityCurrent() {
        Console.info("☑️ AirQualityCurrent");

        if (this.#cache.airQualityCurrent?.metadata?.tag && !this.#cache.airQualityCurrent?.error) {
            Console.info("✅ AirQualityCurrent", "Using cache");
            return this.#cache.airQualityCurrent;
        }

        const request = {
            url: `${this.endpoint}/airquality/v1/current/${this.latitude}/${this.longitude}`,
            headers: this.headers,
            timeout: this.airQualityTimeout,
        };
        try {
            const body = await fetch(request).then(response => JSON.parse(response?.body ?? "{}"));
            switch (body?.error) {
                case undefined: {
                    this.#cache.airQualityCurrent = body;
                    return body;
                }
                default:
                    throw Error(JSON.stringify(body?.error, null, 2));
            }
        } catch (error) {
            Console.error(`AirQualityCurrent: ${error}`);
        } finally {
            //Console.debug(`airQuality: ${JSON.stringify(airQuality, null, 2)}`);
            Console.info("✅ AirQualityCurrent");
        }
        return {};
    }

    #NormalizePollutantCode(code) {
        return `${code ?? ""}`
            .trim()
            .toLowerCase()
            .replace(/[-_\s]/g, "")
            .replace(".", "");
    }

    #PollutantType(code) {
        return this.#Config.Pollutants[code] ?? this.#Config.Pollutants[this.#NormalizePollutantCode(code)];
    }

    #NormalizeUnit(unit) {
        return `${unit ?? ""}`.trim().toLowerCase().replaceAll("\u03bc", "u").replaceAll("\u00b5", "u").replaceAll("\u00ce\u00bc", "u").replaceAll("\u00c2\u00b5", "u").replaceAll("\u00b3", "3").replaceAll("\u00c2\u00b3", "3").replaceAll(" ", "").replace("/m^3", "/m3");
    }

    #WeatherKitUnit(unit) {
        return this.#Config.Units[unit] ?? this.#Config.Units[this.#NormalizeUnit(unit)];
    }

    async Minutely() {
        Console.info("☑️ Minutely");
        // Availability check: this provider does not support the current country or region.
        if (!this.#Config.Availability.Minutely.includes(this.country)) {
            Console.warn("Minutely", `Unsupported country: ${this.country}`);
            return;
        }

        const request = {
            url: `${this.endpoint}/v7/minutely/5m?location=${this.longitude},${this.latitude}`,
            headers: this.headers,
        };
        let forecastNextHour;
        try {
            const body = await fetch(request).then(response => JSON.parse(response?.body ?? "{}"));
            switch (body?.code) {
                case "200": {
                    const timeStamp = Math.trunc(Date.now() / 1000);
                    let minuteStemp = new Date(body?.updateTime).setSeconds(0, 0);
                    minuteStemp = minuteStemp.valueOf() / 1000;
                    forecastNextHour = {
                        metadata: {
                            attributionUrl: body?.fxLink,
                            expireTime: timeStamp + QWeather.#TTL.minutely,
                            language: "zh-CN", // `${this.language}-${this.country}`, // body?.lang,
                            latitude: this.latitude,
                            longitude: this.longitude,
                            providerName: "QWeather",
                            readTime: timeStamp,
                            reportedTime: QWeather.#ToUnixTime(body?.updateTime, timeStamp),
                            temporarilyUnavailable: false,
                            sourceType: "MODELED",
                        },
                        condition: [],
                        forecastEnd: 0,
                        forecastStart: minuteStemp,
                        minutes: body?.minutely
                            ?.map(minutely => {
                                const minute = {
                                    perceivedPrecipitationIntensity: 0,
                                    precipitationChance: 0,
                                    precipitationIntensity: Number.parseFloat(minutely.precip) * 12,
                                    startTime: new Date(minutely.fxTime) / 1000,
                                };
                                let minutes = [{ ...minute }, { ...minute }, { ...minute }, { ...minute }, { ...minute }];
                                minutes = minutes.map((minute, index) => {
                                    minute.startTime = minute.startTime + index * 60;
                                    return minute;
                                });
                                return minutes;
                            })
                            .flat(Number.POSITIVE_INFINITY),
                        summary: [],
                    };
                    forecastNextHour.minutes.length = Math.min(85, forecastNextHour.minutes.length);
                    forecastNextHour.forecastEnd = minuteStemp + 60 * forecastNextHour.minutes.length;
                    forecastNextHour.minutes = ForecastNextHour.Minute(forecastNextHour.minutes, body?.summary, "mmph");
                    forecastNextHour.summary = ForecastNextHour.Summary(forecastNextHour.minutes);
                    forecastNextHour.condition = ForecastNextHour.Condition(forecastNextHour.summary);
                    break;
                }
                case "204":
                case "400":
                case "401":
                case "402":
                case "403":
                case "404":
                case "429":
                case "500":
                case undefined:
                    throw Error(body?.code);
            }
        } catch (error) {
            Console.error(`Minutely: ${error}`);
        } finally {
            //Console.debug(`forecastNextHour: ${JSON.stringify(forecastNextHour, null, 2)}`);
            Console.info("✅ Minutely");
        }
        return forecastNextHour;
    }

    async Hourly(hours = 168) {
        Console.info("☑️ Hourly", `host: ${this.host}`);
        const request = {
            url: `${this.endpoint}/v7/weather/${hours}h?location=${this.longitude},${this.latitude}`,
            headers: this.headers,
        };
        let forecastHourly;
        try {
            const body = await fetch(request).then(response => JSON.parse(response?.body ?? "{}"));
            switch (body?.code) {
                case "200": {
                    const timeStamp = Math.trunc(Date.now() / 1000);
                    forecastHourly = {
                        metadata: {
                            attributionUrl: body?.fxLink,
                            expireTime: timeStamp + QWeather.#TTL.hourly,
                            language: "zh-CN", // `${this.language}-${this.country}`, // body?.lang,
                            latitude: this.latitude,
                            longitude: this.longitude,
                            providerName: "QWeather",
                            readTime: timeStamp,
                            reportedTime: QWeather.#ToUnixTime(body?.updateTime, timeStamp),
                            temporarilyUnavailable: false,
                            sourceType: "STATION",
                        },
                        hours: body?.hourly?.map(hourly => {
                            const precipitationAmount = QWeather.#Number(hourly?.precip, 0);
                            const conditionCode = Weather.RefineRainConditionByPrecipitation(Weather.ConvertWeatherCode(hourly?.text), precipitationAmount);
                            return {
                                cloudCover: Number.parseInt(hourly?.cloud, 10),
                                // cloudCoverHighAltPct: 0, // Not given
                                // cloudCoverLowAltPct: 0, // Not given
                                // cloudCoverMidAltPct: 0, // Not given
                                conditionCode,
                                // daylight: false, // Not given
                                forecastStart: (new Date(hourly?.fxTime).getTime() / 1000) | 0,
                                humidity: Number.parseInt(hourly?.humidity, 10),
                                perceivedPrecipitationIntensity: precipitationAmount,
                                precipitationAmount,
                                precipitationChance: Number.parseInt(hourly?.pop, 10),
                                precipitationIntensity: precipitationAmount,
                                precipitationType: precipitationAmount > 0 ? "RAIN" : undefined,
                                pressure: Number.parseFloat(hourly?.pressure),
                                // pressureTrend: "", // Not given
                                // snowfallAmount: 0, // Not given
                                // snowfallIntensity: 0, // Not given
                                temperature: Number.parseFloat(hourly?.temp),
                                // temperatureApparent: 0, // Not given
                                temperatureDewPoint: Number.parseFloat(hourly?.dew),
                                // uvIndex: 0, // Not given
                                // visibility: 0, // Not given
                                windDirection: Number.parseInt(hourly?.wind360, 10),
                                // windGust: 0, // Not given
                                windSpeed: Number.parseFloat(hourly?.windSpeed),
                            };
                        }),
                    };
                    break;
                }
                case "204":
                case "400":
                case "401":
                case "402":
                case "403":
                case "404":
                case "429":
                case "500":
                case undefined:
                    throw Error(body?.code);
            }
        } catch (error) {
            Console.error(`Hourly: ${error}`);
        } finally {
            //Console.debug(`airQuality: ${JSON.stringify(forecastHourly, null, 2)}`);
            Console.info("✅ Hourly");
        }
        return forecastHourly;
    }

    async Daily(days = 10) {
        Console.info("☑️ Daily", `host: ${this.host}`);
        const request = {
            url: `${this.endpoint}/v7/weather/${days}d?location=${this.longitude},${this.latitude}`,
            headers: this.headers,
        };
        let forecastDaily;
        try {
            const body = await fetch(request).then(response => JSON.parse(response?.body ?? "{}"));
            switch (body?.code) {
                case "200": {
                    const timeStamp = Math.trunc(Date.now() / 1000);
                    const reportedDate = new Date(body?.updateTime);
                    const metadata = {
                        attributionUrl: body?.fxLink,
                        expireTime: timeStamp + QWeather.#TTL.daily,
                        language: "zh-CN", // `${this.language}-${this.country}`, // body?.lang,
                        latitude: this.latitude,
                        longitude: this.longitude,
                        providerName: "QWeather",
                        readTime: timeStamp,
                        reportedTime: QWeather.#ToUnixTime(body?.updateTime, timeStamp),
                        temporarilyUnavailable: false,
                        sourceType: "STATION",
                    };
                    const timezoneOffset = Number.isFinite(reportedDate.getTime()) ? reportedDate.getTimezoneOffset() : 0;
                    forecastDaily = {
                        metadata: metadata,
                        days: body?.daily?.map(daily => {
                            const timeStamp = ((Date.parse(daily?.fxDate) / 1000) | 0) + timezoneOffset * 60; // Convert local date to a Unix timestamp.
                            const precipitationAmount = QWeather.#Number(daily?.precip, 0);
                            const daytimeCondition = Weather.RefineRainConditionByPrecipitation(Weather.ConvertWeatherCode(daily?.textDay), precipitationAmount, "daily");
                            const overnightCondition = Weather.RefineRainConditionByPrecipitation(Weather.ConvertWeatherCode(daily?.textNight), precipitationAmount, "daily");
                            return {
                                forecastStart: timeStamp,
                                forecastEnd: timeStamp + 24 * 3600, // 24 hours
                                // conditionCode: Weather.ConvertWeatherCode(daily?.textDay), // Not given; use daytime data instead.
                                // Use the whole-day humidity value instead.
                                // humidityMax: daily?.humidity, // Not Accurate
                                // humidityMin: daily?.humidity, // Not Accurate
                                maxUvIndex: Number.parseInt(daily?.uvIndex, 10),
                                moonPhase: Weather.ConvertMoonPhase(daily?.moonPhase),
                                moonrise: this.#ConvertTimeStamp(daily?.fxDate, daily?.moonrise),
                                moonset: this.#ConvertTimeStamp(daily?.fxDate, daily?.moonset),
                                precipitationAmount,
                                // precipitationAmountByType: [], // Not given
                                // precipitationChance: 0, // Not given
                                precipitationType: precipitationAmount > 0 ? "RAIN" : undefined,
                                // snowfallAmount: 0, // Not given
                                // solarMidnight: 0, // Not given
                                // solarNoon: 0, // Not given
                                sunrise: this.#ConvertTimeStamp(daily?.fxDate, daily?.sunrise),
                                // sunriseAstronomical: 0, // Not given
                                // sunriseCivil: 0, // Not given
                                // sunriseNautical: 0, // Not given
                                sunset: this.#ConvertTimeStamp(daily?.fxDate, daily?.sunset),
                                // sunsetAstronomical: 0, // Not given
                                // sunsetCivil: 0, // Not given
                                // sunsetNautical: 0, // Not given
                                temperatureMax: Number.parseFloat(daily?.tempMax),
                                // temperatureMaxTime: 0, // Not given
                                temperatureMin: Number.parseFloat(daily?.tempMin),
                                // temperatureMinTime: 0, // Not given
                                // visibilityMax: 0, // Not given
                                // visibilityMin: 0, // Not given
                                // windGustSpeedMax: 0, // Not given
                                windSpeedAvg: (Number.parseFloat(daily?.windSpeedDay) * 7 + Number.parseFloat(daily?.windSpeedNight) * 17) / 24, // Weighted average: 7 daytime hours and 17 nighttime hours.
                                // windSpeedMax: 0, // Not given
                                daytimeForecast: {
                                    forecastStart: timeStamp + 7 * 3600, // 7 hours
                                    forecastEnd: timeStamp + 7 * 3600 + 12 * 3600, // 7 + 12 hours
                                    // cloudCover: 0, // Not given
                                    // cloudCoverHighAltPct: 0, // Not given
                                    // cloudCoverLowAltPct: 0, // Not given
                                    // cloudCoverMidAltPct: 0, // Not given
                                    conditionCode: daytimeCondition,
                                    // Use the whole-day humidity value instead.
                                    // humidityMax: daily?.humidity, // Not Accurate
                                    // humidityMin: daily?.humidity, // Not Accurate
                                    precipitationAmount,
                                    // precipitationAmountByType: [], // Not given
                                    // precipitationChance: 0, // Not given
                                    precipitationType: precipitationAmount > 0 ? "RAIN" : undefined,
                                    // snowfallAmount: 0, // Not given
                                    // temperatureMax: 0, // Not given
                                    // temperatureMin: 0, // Not given
                                    // Use the whole-day visibility value instead.
                                    // visibilityMax: 0, // Not given
                                    // visibilityMin: 0, // Not given
                                    windDirection: Number.parseInt(daily?.wind360Day, 10),
                                    // windGustSpeedMax: 0, // Not given
                                    windSpeed: Number.parseFloat(daily?.windSpeedDay),
                                    // windSpeedMax: 0, // Not given
                                },
                                overnightForecast: {
                                    forecastStart: timeStamp + 19 * 3600, // 19 hours
                                    forecastEnd: timeStamp + 19 * 3600 + 12 * 3600, // 19 + 12 hours
                                    // cloudCover: 0, // Not given
                                    // cloudCoverHighAltPct: 0, // Not given
                                    // cloudCoverLowAltPct: 0, // Not given
                                    // cloudCoverMidAltPct: 0, // Not given
                                    conditionCode: overnightCondition,
                                    // Use the whole-day humidity value instead.
                                    // humidityMax: daily?.humidity, // Not Accurate
                                    // humidityMin: daily?.humidity, // Not Accurate
                                    precipitationAmount,
                                    // precipitationAmountByType: [], // Not given
                                    // precipitationChance: 0, // Not given
                                    precipitationType: precipitationAmount > 0 ? "RAIN" : undefined,
                                    // snowfallAmount: 0, // Not given
                                    // temperatureMax: 0, // Not given
                                    // temperatureMin: 0, // Not given
                                    // Use the whole-day visibility value instead.
                                    // visibilityMax: 0, // Not given
                                    // visibilityMin: 0, // Not given
                                    windDirection: Number.parseInt(daily?.wind360Night, 10),
                                    // windGustSpeedMax: 0, // Not given
                                    windSpeed: Number.parseFloat(daily?.windSpeedNight),
                                    // windSpeedMax: 0, // Not given
                                },
                            };
                        }),
                    };
                    break;
                }
                case "204":
                case "400":
                case "401":
                case "402":
                case "403":
                case "404":
                case "429":
                case "500":
                case undefined:
                    throw Error(body?.code);
            }
        } catch (error) {
            Console.error(`Daily: ${error}`);
        } finally {
            //Console.debug(`airQuality: ${JSON.stringify(forecastDaily, null, 2)}`);
            Console.info("✅ Daily");
        }
        return forecastDaily;
    }

    async #HistoricalAir(locationID = new Number(), date = time("yyyyMMdd", Date.now() - 24 * 60 * 60 * 1000)) {
        Console.info("☑️ HistoricalAir", `locationID: ${locationID}`, `date: ${date}`);
        const request = {
            url: `${this.endpoint}/v7/historical/air/?location=${locationID}&date=${date}`,
            headers: this.headers,
        };
        try {
            const body = await fetch(request).then(response => JSON.parse(response?.body ?? "{}"));
            switch (body?.code) {
                case "200": {
                    return body;
                }
                case "204":
                case "400":
                case "401":
                case "402":
                case "403":
                case "404":
                case "429":
                case "500":
                case undefined:
                    throw Error(body?.code);
            }
        } catch (error) {
            Console.error(`HistoricalAir: ${error}`);
        } finally {
            //Console.debug(`airQuality: ${JSON.stringify(airQuality, null, 2)}`);
            Console.info("✅ HistoricalAir");
        }
        return {};
    }

    #Metadata(attributionUrl = `https://www.qweather.com/`, sourceType = "MODELED", temporarilyUnavailable = false, options = {}) {
        const timeStamp = Math.trunc(Date.now() / 1000);
        const expireSeconds = options.expireSeconds ?? QWeather.#TTL.airQuality;
        return {
            longitude: this.longitude,
            providerName: "QWeather",
            reportedTime: QWeather.#ToUnixTime(options.reportedTime, timeStamp),
            latitude: this.latitude,
            expireTime: timeStamp + expireSeconds,
            attributionUrl,
            temporarilyUnavailable,
            readTime: timeStamp,
            sourceType,
        };
    }

    /**
     * Build WeatherKit-style pollutant objects from the airquality/v1/current data source.
     * @link https://dev.qweather.com/docs/airquality/
     * @param {Array<{
     *   code: string,
     *   concentration: { value: number, unit: string },
     *   subIndexes?: Array<{ code: string, aqi: number }>
     * }>} pollutantsObj - Raw pollutant array.
     * @param {string} [scaleCode] - Target index scale code, such as cn-mee or us-epa.
     * @returns {Array<{
     *   pollutantType: string,
     *   amount: number,
     *   units: string,
     *   index?: number
     * }>} Converted pollutant array.
     */
    #CreatePollutants(pollutantsObj, scaleCode) {
        Console.info("☑️ CreatePollutants");
        Console.debug(`pollutantsObj: ${JSON.stringify(pollutantsObj)}`);

        // TODO: what is ppmC? https://dev.qweather.com/docs/resource/air-info/#pollutants
        const pollutants = (Array.isArray(pollutantsObj) ? pollutantsObj : [])
            .filter(pollutant => pollutant?.concentration && this.#NormalizeUnit(pollutant.concentration.unit) !== "ppmc")
            .map(({ code, concentration, subIndexes = [] }) => {
                const { value, unit } = concentration;
                const pollutantType = this.#PollutantType(code);
                if (!pollutantType || pollutantType === "NOT_AVAILABLE") return undefined;
                if (!Number.isFinite(Number(value))) return undefined;
                const indexObj = subIndexes.find(subIndex => subIndex.code === scaleCode);
                if (scaleCode && !indexObj) Console.warn("CreatePollutants", `No index for ${pollutantType} was found for required scale`);

                const { ugm3, mgm3, ppb, ppm } = AirQuality.Config.Units.WeatherKit;
                switch (this.#WeatherKitUnit(unit)) {
                    case mgm3:
                        return { pollutantType, amount: AirQuality.ConvertUnit(value, mgm3, ugm3), units: ugm3, index: scaleCode ? (indexObj?.aqi ?? -1) : undefined };
                    case ppm:
                        return { pollutantType, amount: AirQuality.ConvertUnit(value, ppm, ppb), units: ppb, index: scaleCode ? (indexObj?.aqi ?? -1) : undefined };
                    default:
                        if (!this.#WeatherKitUnit(unit)) return undefined;
                        return { pollutantType, amount: Number(value), units: this.#WeatherKitUnit(unit), index: scaleCode ? (indexObj?.aqi ?? -1) : undefined };
                }
            })
            .filter(Boolean);

        Console.info("✅ CreatePollutants", `count: ${pollutants.length}`);
        return pollutants;
    }

    /**
     * Build WeatherKit-style pollutant objects from v7/air/now and historical/air data sources.
     * @link https://dev.qweather.com/docs/resource/unit/
     * @param {Object} pollutantsObj - Pollutant key-value object returned by the v7 API.
     * @returns {Array<{amount: number, pollutantType: string, units: string}>} Converted pollutant array.
     */
    #CreatePollutantsV7(pollutantsObj) {
        Console.info("☑️ CreatePollutantsV7");
        Console.debug(`pollutantsObj: ${JSON.stringify(pollutantsObj)}`);

        const { mgm3, ugm3 } = AirQuality.Config.Units.WeatherKit;
        const pollutants = Object.entries(pollutantsObj ?? {})
            .map(([name, amount]) => {
                const parsedAmount = Number.parseFloat(amount);
                const pollutantType = this.#PollutantType(name);
                if (!Number.isFinite(parsedAmount) || !pollutantType || pollutantType === "NOT_AVAILABLE") return null;
                switch (this.#NormalizePollutantCode(name)) {
                    case "co":
                        return {
                            amount: AirQuality.ConvertUnit(parsedAmount, mgm3, ugm3),
                            pollutantType,
                            units: ugm3,
                        };
                    case "no":
                    case "no2":
                    case "so2":
                    case "o3":
                    case "nox":
                    case "pm25":
                    case "pm10":
                        return {
                            amount: parsedAmount,
                            pollutantType,
                            units: ugm3,
                        };
                    default:
                        return null;
                }
            })
            .filter(Boolean);

        Console.info("✅ CreatePollutantsV7", `count: ${pollutants.length}`);
        return pollutants;
    }

    async CurrentAirQuality(forcePrimaryPollutant = true, preferredStandard = "Provider") {
        // Availability check: this provider does not support the current country or region.
        if (!this.#Config.Availability.AirQuality.includes(this.country)) {
            Console.warn("CurrentAirQuality", `Unsupported country: ${this.country}`);
            return {
                metadata: this.#Metadata(`https://www.qweather.com/air/a/${this.latitude},${this.longitude}?from=AppleWeatherService`, undefined, true),
                pollutants: [],
                previousDayComparison: AirQuality.Config.CompareCategoryIndexes.UNKNOWN,
            };
        }

        const findSupportedIndex = indexes => {
            Console.info("☑️ findSupportedIndex", `preferredStandard: ${preferredStandard}`);

            const supportedCodes = ["cn-mee", "cn-mee-1h", "eu-eea", "us-epa", "us-epa-nc"];
            const preferredCodes =
                {
                    US: ["us-epa", "us-epa-nc"],
                    CN: ["cn-mee", "cn-mee-1h"],
                }[preferredStandard] ?? [];

            for (const code of preferredCodes) {
                const index = indexes?.find(index => index.code === code);
                if (index) {
                    Console.info("✅ indexCodeToScale", `index.code: ${index.code}`);
                    return index;
                }
            }

            for (const index of indexes) {
                if (supportedCodes.includes(index.code)) {
                    Console.info("✅ indexCodeToScale", `index.code: ${index.code}`);
                    return index;
                }
            }

            return {};
        };

        const indexCodeToScale = code => {
            Console.info("☑️ indexCodeToScale", `code: ${code}`);

            const { HJ6332012, EPA_NowCast, EU_EAQI } = AirQuality.Config.Scales;
            switch (code) {
                // We don't need calcualtion so they are same
                case "cn-mee":
                case "cn-mee-1h":
                    Console.info("✅ indexCodeToScale", "HJ6332012");
                    return HJ6332012;
                case "us-epa":
                case "us-epa-nc":
                    Console.info("✅ indexCodeToScale", "EPA_NowCast");
                    return EPA_NowCast;
                case "eu-eea":
                    Console.info("✅ indexCodeToScale", "EU_EAQI");
                    return EU_EAQI;
                default:
                    Console.error("indexCodeToScale", "Unsupported code");
                    return {};
            }
        };

        Console.info("☑️ CurrentAirQuality");
        const airQualityCurrent = await this.#AirQualityCurrent();
        if (!Array.isArray(airQualityCurrent.pollutants)) {
            Console.warn("CurrentAirQuality", "QWeather airquality/v1 unavailable, trying v7/air/now");
            const legacyAirQuality = await this.AirNow();
            if (legacyAirQuality?.metadata && !legacyAirQuality.metadata.temporarilyUnavailable && Number.isFinite(Number(legacyAirQuality.index))) {
                Console.info("✅ CurrentAirQuality", "Using QWeather v7/air/now fallback");
                return legacyAirQuality;
            }
            Console.error("AirQuality", "Failed to get current air quality data.");
            return {
                metadata: this.#Metadata(
                    // TODO: &lang=zh
                    `https://www.qweather.com/air/a/${this.latitude},${this.longitude}?from=AppleWeatherService`,
                    undefined,
                    true,
                ),
                pollutants: [],
                previousDayComparison: AirQuality.Config.CompareCategoryIndexes.UNKNOWN,
            };
        }

        const supportedIndex = findSupportedIndex(airQualityCurrent.indexes);
        const scale = indexCodeToScale(supportedIndex?.code);

        const particularAirQuality = {
            metadata: this.#Metadata(
                // TODO: &lang=zh
                `https://www.qweather.com/air/a/${this.latitude},${this.longitude}?from=AppleWeatherService`,
            ),
            pollutants: this.#CreatePollutants(airQualityCurrent.pollutants, supportedIndex?.code),
            previousDayComparison: AirQuality.Config.CompareCategoryIndexes.UNKNOWN,
        };

        if (particularAirQuality.pollutants.length === 0) {
            Console.warn("CurrentAirQuality", "QWeather airquality/v1 returned no usable pollutants, trying v7/air/now");
            const legacyAirQuality = await this.AirNow();
            if (legacyAirQuality?.pollutants?.length) {
                Console.info("CurrentAirQuality", `Use pollutants from QWeather v7/air/now, count: ${legacyAirQuality.pollutants.length}`);
                particularAirQuality.metadata.providerName = [particularAirQuality.metadata.providerName, "Pollutants: QWeather v7/air/now"].filter(Boolean).join("\n");
                particularAirQuality.pollutants = legacyAirQuality.pollutants;
            }
        }

        if (!supportedIndex?.code || !scale?.categories) {
            Console.error("AirQuality", "No supported index found", `airQualityCurrent.indexes[].code = ${JSON.stringify(airQualityCurrent.indexes?.map(({ code }) => code))}`);
            return {
                ...particularAirQuality,
                index: -1,
                isSignificant: false,
                categoryIndex: -1,
                primaryPollutant: "NOT_AVAILABLE",
                scale: AirQuality.ToWeatherKitScale(AirQuality.Config.Scales.HJ6332012.weatherKitScale),
            };
        }

        const categoryIndex = Number.parseInt(supportedIndex.level, 10);
        const apiPrimaryPollutant = this.#Config.Pollutants[supportedIndex.primaryPollutant?.code] || "NOT_AVAILABLE";
        Console.debug(`apiPrimaryPollutant: ${apiPrimaryPollutant}`);

        if (!forcePrimaryPollutant && apiPrimaryPollutant === "NOT_AVAILABLE") {
            Console.info("CurrentAirQuality", "Max index of pollutants is <= 50, primaryPollutant will be NOT_AVAILABLE.");
        }

        const airQuality = {
            metadata: this.#Metadata(
                // TODO: &lang=zh
                `https://www.qweather.com/air/a/${this.latitude},${this.longitude}?from=AppleWeatherService`,
            ),
            categoryIndex,
            index: supportedIndex.aqi,
            isSignificant: categoryIndex >= scale.categories.significantIndex,
            ...particularAirQuality,
            primaryPollutant: apiPrimaryPollutant,
            scale: AirQuality.ToWeatherKitScale(scale.weatherKitScale),
        };

        if (airQuality.primaryPollutant === "NOT_AVAILABLE") {
            const calculatedPrimaryPollutant = AirQuality.PrimaryPollutant(particularAirQuality.pollutants, scale.categories);
            const isNotAvailable = !forcePrimaryPollutant && calculatedPrimaryPollutant.index <= 50;
            if (isNotAvailable) {
                Console.info("CurrentAirQuality", `Max index of pollutants ${calculatedPrimaryPollutant.pollutantType} = ${calculatedPrimaryPollutant.index} is <= 50, primaryPollutant will be set to NOT_AVAILABLE.`);
            }
            if (!isNotAvailable) airQuality.primaryPollutant = calculatedPrimaryPollutant.pollutantType;
        }

        Console.info("✅ CurrentAirQuality");
        return airQuality;
    }

    async YesterdayAirQuality(locationInfo) {
        Console.info("☑️ YesterdayAirQuality", `locationInfo ${JSON.stringify(locationInfo)}`);
        const failedAirQuality = {
            metadata: this.#Metadata(undefined, undefined, true),
            categoryIndex: -1,
            pollutants: [],
        };

        // Availability check: this provider does not support the current country or region.
        if (!this.#Config.Availability.AirQuality.includes(this.country)) {
            Console.warn("YesterdayAirQuality", `Unsupported country: ${this.country}`);
            return failedAirQuality;
        }

        // Some locationID at Hong Kong and Macau with length 9 is supported
        if (!locationInfo || locationInfo.iso === "TW" || locationInfo.id.length !== 9) {
            Console.error("YesterdayAirQuality", "Unsupported location");
            return failedAirQuality;
        }

        const historicalAir = await this.#HistoricalAir(locationInfo.id);
        if (!historicalAir.airHourly) {
            Console.error("YesterdayAirQuality", `Failed to get HistoricalAir(${locationInfo.id})`);
            return failedAirQuality;
        }

        const hour = new Date().getHours();
        const categoryIndex = Number.parseInt(historicalAir.airHourly[hour].level, 10);
        const index = Number.parseInt(historicalAir.airHourly[hour].aqi, 10);
        const pollutants = this.#CreatePollutantsV7(historicalAir.airHourly[hour]);
        Console.debug(`hour: ${hour}`, `index: ${index}`);

        Console.info("✅ YesterdayAirQuality", `pollutants: ${JSON.stringify(pollutants)}`, `categoryIndex: ${categoryIndex}`);
        return {
            metadata: this.#Metadata(historicalAir.fxLink),
            categoryIndex,
            index,
            pollutants,
            primaryPollutant: this.#Config.Pollutants[historicalAir.airHourly[hour].primary] || "NOT_AVAILABLE",
            scale: AirQuality.ToWeatherKitScale(AirQuality.Config.Scales.HJ6332012.weatherKitScale),
        };
    }

    #ConvertTimeStamp(fxDate, time) {
        const dateTime = `${fxDate}T${time}:00+08:00`;
        return (new Date(dateTime).getTime() / 1000) | 0;
    }
}
