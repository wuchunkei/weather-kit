import { Console, fetch } from "@nsnanocat/util";
import ForecastNextHour from "./ForecastNextHour.mjs";

export default class QWeatherPrecipitation {
    constructor(parameters, token, host) {
        this.Name = "QWeatherPrecipitation";
        this.Version = "1.0.0";
        Console.log(`🟧 ${this.Name} v${this.Version}`);
        this.endpoint = QWeatherPrecipitation.#NormalizeEndpoint(host || "devapi.qweather.com");
        this.headers = { "X-QW-Api-Key": token };
        this.language = parameters.language;
        this.latitude = parameters.latitude;
        this.longitude = parameters.longitude;
        this.country = parameters.country;
    }

    static #TTL = {
        minutely: 5 * 60,
    };

    static #Availability = {
        Minutely: ["CN", "HK", "MO"],
    };

    static #NormalizeEndpoint(host = "devapi.qweather.com") {
        const endpoint = /^https?:\/\//i.test(host) ? host : `https://${host}`;
        return endpoint.replace(/\/+$/, "");
    }

    static #ToUnixTime(value, fallback = Math.trunc(Date.now() / 1000)) {
        const timestamp = Math.trunc(new Date(value).getTime() / 1000);
        return Number.isFinite(timestamp) && timestamp > 0 ? timestamp : fallback;
    }

    async Minutely() {
        Console.info("☑️ Minutely");
        if (!QWeatherPrecipitation.#Availability.Minutely.includes(this.country)) {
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
                    let minuteStamp = new Date(body?.updateTime).setSeconds(0, 0);
                    minuteStamp = minuteStamp.valueOf() / 1000;
                    forecastNextHour = {
                        metadata: {
                            attributionUrl: body?.fxLink,
                            expireTime: timeStamp + QWeatherPrecipitation.#TTL.minutely,
                            language: "zh-CN",
                            latitude: this.latitude,
                            longitude: this.longitude,
                            providerName: "QWeather",
                            readTime: timeStamp,
                            reportedTime: QWeatherPrecipitation.#ToUnixTime(body?.updateTime, timeStamp),
                            temporarilyUnavailable: false,
                            sourceType: "MODELED",
                        },
                        condition: [],
                        forecastEnd: 0,
                        forecastStart: minuteStamp,
                        minutes: body?.minutely
                            ?.map(minutely => {
                                const minute = {
                                    perceivedPrecipitationIntensity: 0,
                                    precipitationChance: 0,
                                    precipitationIntensity: Number.parseFloat(minutely.precip) * 12,
                                    startTime: new Date(minutely.fxTime) / 1000,
                                };
                                return [{ ...minute }, { ...minute }, { ...minute }, { ...minute }, { ...minute }].map((minute, index) => {
                                    minute.startTime += index * 60;
                                    return minute;
                                });
                            })
                            .flat(Number.POSITIVE_INFINITY),
                        summary: [],
                    };
                    forecastNextHour.minutes.length = Math.min(85, forecastNextHour.minutes.length);
                    forecastNextHour.forecastEnd = minuteStamp + 60 * forecastNextHour.minutes.length;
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
            Console.info("✅ Minutely");
        }
        return forecastNextHour;
    }
}
