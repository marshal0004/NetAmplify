import { Strategy } from 'passport-jwt';
import { AuthService, type JwtPayload } from '../auth.service';
declare const JwtStrategy_base: new (...args: [opt: import("passport-jwt").StrategyOptionsWithRequest] | [opt: import("passport-jwt").StrategyOptionsWithoutRequest]) => Strategy & {
    validate(...args: any[]): unknown;
};
export declare class JwtStrategy extends JwtStrategy_base {
    private readonly _auth;
    constructor(_auth: AuthService);
    validate(payload: JwtPayload): Promise<{
        id: string;
        email: string;
        name: string;
        role: string;
    }>;
}
export {};
