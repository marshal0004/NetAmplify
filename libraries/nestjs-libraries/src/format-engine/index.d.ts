export type { Formatter, FormatEnginePostCard, FormatEngineProfile, FormatEngineOptions, FormattedPost, FormatResult, } from './types';
import type { Platform } from '@prisma/client';
import type { Formatter, FormatEnginePostCard, FormatEngineProfile, FormatEngineOptions, FormattedPost, FormatResult } from './types';
export declare const FORMATTERS: Partial<Record<Platform, Formatter>>;
export declare function formatForPlatform(platform: Platform, postCard: FormatEnginePostCard, profile?: FormatEngineProfile | null, options?: FormatEngineOptions): FormattedPost;
export declare function formatForAllPlatforms(postCard: FormatEnginePostCard, profile: FormatEngineProfile | null, optionsByPlatform?: Partial<Record<Platform, FormatEngineOptions>>): Partial<Record<Platform, FormatResult>>;
export declare class FormatEngine {
    format(platform: Platform, postCard: FormatEnginePostCard, profile?: FormatEngineProfile | null, options?: FormatEngineOptions): FormattedPost;
    formatAll(postCard: FormatEnginePostCard, profile: FormatEngineProfile | null, optionsByPlatform?: Partial<Record<Platform, FormatEngineOptions>>): Partial<Record<Platform, FormatResult>>;
}
