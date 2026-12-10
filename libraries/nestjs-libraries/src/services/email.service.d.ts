import { EmailInterface } from "../emails/email.interface";
export declare class EmailService {
    emailService: EmailInterface;
    constructor();
    hasProvider(): boolean;
    selectProvider(provider: string): EmailInterface;
    sendEmailSync(to: string, subject: string, html: string, replyTo?: string): Promise<void>;
}
