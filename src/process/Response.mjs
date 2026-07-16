import { Console } from "@nsnanocat/util";
import * as flatbuffers from "flatbuffers";
import OpenWeather from "../class/OpenWeather.mjs";
import QWeatherPrecipitation from "../class/QWeatherPrecipitation.mjs";
import WeatherKit2 from "../class/WeatherKit2.mjs";
import database from "../function/database.mjs";
import parseWeatherKitURL from "../function/parseWeatherKitURL.mjs";
import patchFlatBufferRootTableField from "../function/patchFlatBufferRootTableField.mjs";
import setENV from "../function/setENV.mjs";

const ORIGINAL_COUNTRY_HEADER = "X-iRingo-Original-Country";
const FORECAST_NEXT_HOUR_FIELD_ID = 4;

function getHeader(headers, name) {
    const lowerName = name.toLowerCase();
    const entry = Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === lowerName);
    return entry?.[1];
}

function asUint8Array(bytes) {
    if (bytes instanceof Uint8Array) return bytes;
    if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
    if (ArrayBuffer.isView(bytes)) return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return new Uint8Array();
}

function encodeForecastNextHour(forecastNextHour) {
    const Builder = new flatbuffers.Builder();
    const WeatherData = WeatherKit2.encode(Builder, "forecastNextHour", forecastNextHour);
    Builder.finish(WeatherData);
    return Builder.asUint8Array();
}

function patchForecastNextHour(rawBody, forecastNextHour) {
    return patchFlatBufferRootTableField(rawBody, FORECAST_NEXT_HOUR_FIELD_ID, encodeForecastNextHour(forecastNextHour));
}

function createProviderEnviroments(parameters, Settings) {
    const enviroments = { country: parameters.country, language: parameters.language, latitude: parameters.latitude, longitude: parameters.longitude };
    Object.defineProperties(enviroments, {
        openWeather: {
            get() {
                if (!this._openWeather) this._openWeather = new OpenWeather(parameters, Settings?.API?.OpenWeather?.Token, Settings?.API?.OpenWeather?.URL);
                return this._openWeather;
            },
        },
        qWeather: {
            get() {
                if (!this._qWeather) this._qWeather = new QWeatherPrecipitation(parameters, Settings?.API?.QWeather?.Token, Settings?.API?.QWeather?.Host);
                return this._qWeather;
            },
        },
    });
    return enviroments;
}

function shouldInjectForecastNextHour(parameters, Settings) {
    return Settings?.NextHour?.Provider !== "WeatherKit" && parameters.dataSets?.includes("forecastNextHour");
}

function hasUsableForecastNextHour(forecastNextHour) {
    return !!forecastNextHour?.metadata && !forecastNextHour.metadata.temporarilyUnavailable && Array.isArray(forecastNextHour?.minutes) && forecastNextHour.minutes.length !== 0 && forecastNextHour.minutes.some(minute => Number.isFinite(Number(minute?.startTime)) && Number.isFinite(Number(minute?.precipitationIntensity)));
}

async function FetchProviderData(method, provider, enviroments) {
    switch (provider) {
        case "QWeather":
            return await enviroments.qWeather[method]();
        case "OpenWeather":
            return await enviroments.openWeather[method]();
        case "WeatherKit":
        default:
            return undefined;
    }
}

async function FetchOpenWeatherFallback(method, fallbackProvider, enviroments, context) {
    switch (fallbackProvider) {
        case "QWeather": {
            Console.warn(context, "OpenWeather unavailable, fallback to QWeather");
            return await FetchProviderData(method, "QWeather", enviroments);
        }
        case "WeatherKit":
        default:
            Console.warn(context, "OpenWeather unavailable, fallback to WeatherKit");
            return undefined;
    }
}

async function InjectForecastNextHour(forecastNextHour, Settings, enviroments) {
    Console.info("☑️ InjectForecastNextHour");
    if (forecastNextHour && Settings?.NextHour?.Provider === "WeatherKit") {
        Console.info("✅ InjectForecastNextHour");
        return forecastNextHour;
    }

    let newForecastNextHour;
    switch (Settings?.NextHour?.Provider) {
        case "OpenWeather":
            newForecastNextHour = await enviroments.openWeather.Minutely();
            if (!hasUsableForecastNextHour(newForecastNextHour)) newForecastNextHour = await FetchOpenWeatherFallback("Minutely", Settings?.NextHour?.Fallback?.Provider, enviroments, "InjectForecastNextHour");
            break;
        case "QWeather":
            newForecastNextHour = await enviroments.qWeather.Minutely();
            break;
        case "WeatherKit":
        default:
            break;
    }

    if (hasUsableForecastNextHour(newForecastNextHour)) {
        newForecastNextHour.metadata = { ...forecastNextHour?.metadata, ...newForecastNextHour.metadata };
        forecastNextHour = { ...forecastNextHour, ...newForecastNextHour };
    }
    Console.info("✅ InjectForecastNextHour");
    return forecastNextHour;
}

function availabilityForNextHour(version, body, Settings, Configs) {
    if (Settings?.NextHour?.Provider === "WeatherKit") return body;
    const availability = Configs?.Availability?.[version] ?? Configs?.Availability?.v2;
    if (!Array.isArray(availability)) return body;
    return availability.includes("forecastNextHour") ? availability : [...availability, "forecastNextHour"];
}

export async function Response($request, $response) {
    const url = new URL($request.url);
    Console.info(`url: ${url.toJSON()}`);
    const FORMAT = ($response.headers?.["Content-Type"] ?? $response.headers?.["content-type"])?.split(";")?.[0];
    Console.info(`FORMAT: ${FORMAT}`);

    const { Settings, Configs } = setENV("iRingo", "WeatherKit", database);
    Console.logLevel = Settings.LogLevel;

    switch (FORMAT) {
        case "text/json":
        case "application/json": {
            let body = JSON.parse($response.body ?? "{}");
            if (url.hostname === "weatherkit.apple.com" && /^\/api\/v[123]\/availability\//.test(url.pathname)) {
                const version = url.pathname.match(/^\/api\/(?<version>v[123])\/availability\//)?.groups?.version;
                body = availabilityForNextHour(version, body, Settings, Configs);
                $response.body = JSON.stringify(body);
            }
            break;
        }
        case "application/vnd.apple.flatbuffer": {
            let rawBody = $response.bodyBytes ? new Uint8Array($response.bodyBytes) : ($response.body ?? new Uint8Array());
            if (url.hostname === "weatherkit.apple.com" && /^\/api\/v[23]\/weather\//.test(url.pathname)) {
                const parameters = parseWeatherKitURL(url);
                parameters.country = getHeader($request.headers, ORIGINAL_COUNTRY_HEADER) ?? parameters.country;
                if (shouldInjectForecastNextHour(parameters, Settings)) {
                    const body = WeatherKit2.decode(new flatbuffers.ByteBuffer(rawBody), "all");
                    const enviroments = createProviderEnviroments(parameters, Settings);
                    body.forecastNextHour = await InjectForecastNextHour(body.forecastNextHour, Settings, enviroments);
                    if (hasUsableForecastNextHour(body.forecastNextHour)) {
                        try {
                            rawBody = patchForecastNextHour(rawBody, body.forecastNextHour);
                        } catch (error) {
                            Console.warn("patchForecastNextHour", error);
                            const Builder = new flatbuffers.Builder();
                            const WeatherData = WeatherKit2.encode(Builder, "all", body);
                            Builder.finish(WeatherData);
                            rawBody = Builder.asUint8Array();
                        }
                    }
                }
            }
            $response.body = rawBody;
            break;
        }
        case "application/protobuf":
        case "application/x-protobuf":
        case "application/vnd.google.protobuf":
        case "application/grpc":
        case "application/grpc+proto":
        case "application/octet-stream":
            $response.body = asUint8Array($response.bodyBytes ?? $response.body);
            break;
        default:
            break;
    }

    return $response;
}
