import { type PlatformConfig } from "../../../../../libraries/nestjs-libraries/src/platforms/config";
import { AdapterRegistry } from "../../../../../libraries/nestjs-libraries/src/platforms/registry";
export declare class PlatformsController {
    private readonly _adapters;
    constructor(_adapters: AdapterRegistry);
    list(): Promise<PlatformConfig[]>;
}
