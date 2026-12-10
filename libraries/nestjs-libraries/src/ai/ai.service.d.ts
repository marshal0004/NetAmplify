import type { Platform } from '@prisma/client';
export interface AiPlatformContent {
    title: string;
    body: string;
    tags: string[];
}
export type AiContentMap = Partial<Record<Platform, AiPlatformContent>>;
export interface GenerateAiContentInput {
    title: string;
    summary: string;
    description: string;
    mediaUrls: string[];
    platforms: Platform[];
}
export declare class AiService {
    private readonly logger;
    private get geminiApiKey();
    private get hasZaiKeys();
    private callZai;
    private callZaiOnce;
    describeMedia(mediaUrls: string[]): Promise<{
        description: string;
    }>;
    private analyzeMedia;
    private guessMime;
    private resolvePublicMediaUrl;
    private fetchRemoteMedia;
    generatePerPlatformContent(input: GenerateAiContentInput): Promise<AiContentMap>;
    private buildZaiWriterRequest;
    private platformGuidance;
    private parseContentMap;
    private extractJson;
    private stripHtml;
    private callGemini;
    private callGeminiOnce;
}
