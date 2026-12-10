import { EmailInterface } from './email.interface';
export declare class EmptyProvider implements EmailInterface {
    name: string;
    validateEnvKeys: string[];
    sendEmail(to: string, subject: string, html: string, _emailFromName: string, _emailFromAddress: string, _replyTo?: string): Promise<string>;
}
