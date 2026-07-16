import { defineConfig } from "@iringo/arguments-builder";
import { logLevel, nextHour, output, precipitationApi, storage } from "./arguments-builder-full.config";

export default defineConfig({
    output: output,
    args: [...nextHour, ...precipitationApi, ...storage, ...logLevel],
});
