"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ioRedis = void 0;
const ioredis_1 = require("ioredis");
class MockRedis {
    constructor() {
        this.data = new Map();
        this.expirations = new Map();
        this.listeners = {};
        this.hgetall = async (_key) => ({});
        this.hset = async (_key, _field, _value) => 1;
        this.hget = async (_key, _field) => null;
        this.hdel = async (_key, _field) => 1;
        this.hincrby = async (_key, _field, _incr) => 0;
        this.sadd = async (_key, _member) => 1;
        this.srem = async (_key, _member) => 1;
        this.smembers = async (_key) => [];
        this.zadd = async (_key, _score, _member) => 1;
        this.zrange = async (_key, _start, _stop) => [];
        this.zrem = async (_key, _member) => 1;
        this.lpush = async (_key, _value) => 1;
        this.rpush = async (_key, _value) => 1;
        this.lpop = async (_key) => null;
        this.rpop = async (_key) => null;
        this.lrange = async (_key, _start, _stop) => [];
        this.llen = async (_key) => 0;
        this.keys = async (_pattern) => [];
        this.scan = async () => [0, []];
        this.multi = () => ({
            exec: async () => [],
            pipeline: () => ({ exec: async () => [] }),
        });
        this.pipeline = () => ({
            exec: async () => [],
        });
        this.duplicate = () => new MockRedis();
    }
    async get(key) {
        var _a;
        if (this.expired(key))
            return null;
        return (_a = this.data.get(key)) !== null && _a !== void 0 ? _a : null;
    }
    async set(key, value, _ttl) {
        this.data.set(key, value);
        return 'OK';
    }
    async del(key) {
        const existed = this.data.has(key);
        this.data.delete(key);
        return existed ? 1 : 0;
    }
    async incr(key) {
        var _a;
        const v = Number((_a = this.data.get(key)) !== null && _a !== void 0 ? _a : '0') + 1;
        this.data.set(key, String(v));
        return v;
    }
    async incrby(key, amount) {
        var _a;
        const v = Number((_a = this.data.get(key)) !== null && _a !== void 0 ? _a : '0') + amount;
        this.data.set(key, String(v));
        return v;
    }
    async decr(key) {
        var _a;
        const v = Number((_a = this.data.get(key)) !== null && _a !== void 0 ? _a : '0') - 1;
        this.data.set(key, String(v));
        return v;
    }
    async expire(key, ttlSeconds) {
        this.expirations.set(key, Date.now() + ttlSeconds * 1000);
        return 1;
    }
    async pexpire(key, ttlMs) {
        this.expirations.set(key, Date.now() + ttlMs);
        return 1;
    }
    async exists(key) {
        return this.data.has(key) && !this.expired(key) ? 1 : 0;
    }
    async ping() {
        return 'PONG';
    }
    async flushdb() {
        this.data.clear();
        this.expirations.clear();
        return 'OK';
    }
    async disconnect() {
        return;
    }
    async quit() {
        return;
    }
    on(event, listener) {
        if (!this.listeners[event])
            this.listeners[event] = [];
        this.listeners[event].push(listener);
        return this;
    }
    off(event, listener) {
        if (this.listeners[event]) {
            this.listeners[event] = this.listeners[event].filter((l) => l !== listener);
        }
        return this;
    }
    once(event, listener) {
        return this.on(event, listener);
    }
    emit(event, ...args) {
        var _a;
        const ls = (_a = this.listeners[event]) !== null && _a !== void 0 ? _a : [];
        for (const l of ls)
            l(...args);
        return ls.length > 0;
    }
    expired(key) {
        const exp = this.expirations.get(key);
        if (exp !== undefined && exp < Date.now()) {
            this.data.delete(key);
            this.expirations.delete(key);
            return true;
        }
        return false;
    }
}
const isTest = process.env.NODE_ENV === 'test' || process.env.VITEST === 'true' || process.env.DISABLE_WORKERS === 'true';
const isRealRedis = process.env.REDIS_URL && process.env.REDIS_URL.startsWith('redis://') && !isTest;
exports.ioRedis = isRealRedis
    ? new ioredis_1.Redis(process.env.REDIS_URL, {
        maxRetriesPerRequest: null,
        connectTimeout: 10000,
    })
    : new MockRedis();
//# sourceMappingURL=redis.service.js.map