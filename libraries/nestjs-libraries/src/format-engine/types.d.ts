export interface FormatEnginePostCard {
    title: string;
    summary: string;
    description: string;
    techStack: string[];
    repoUrl?: string;
    liveUrl?: string;
    imageUrl?: string;
    mediaUrls?: string[];
}
export interface FormatEngineProfile {
    name?: string;
    headline?: string;
    githubUrl?: string;
    portfolioUrl?: string;
}
export interface FormatEngineOptions {
    [key: string]: unknown;
}
export interface FormattedPost {
    title?: string;
    body?: string;
    url?: string;
    hashtags?: string[];
    options?: Record<string, unknown>;
    charCount: number;
    limit: number;
}
export interface FormatResult {
    platform: string;
    formatted: FormattedPost;
    truncated: boolean;
}
export type Formatter = (postCard: FormatEnginePostCard, profile: FormatEngineProfile | null, options: FormatEngineOptions) => FormattedPost;
