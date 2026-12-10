import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { publishApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

const statusConfig: Record<string, string> = {
 QUEUED: 'bg-gray-500/10 text-gray-400',
 PUBLISHING: 'bg-blue-500/10 text-blue-400 animate-pulse',
 SUCCESS: 'bg-green-500/10 text-green-400',
 FAILED: 'bg-red-500/10 text-destructive',
 SKIPPED: 'bg-gray-500/10 text-gray-400',
};

export function History() {
 const [platformFilter, setPlatformFilter] = useState('');
 const [statusFilter, setStatusFilter] = useState('');
 const [retryErrors, setRetryErrors] = useState<Record<string, string>>({});
 const queryClient = useQueryClient();

 const { data, isLoading } = useQuery({
 queryKey: ['posts', 1, platformFilter, statusFilter],
 queryFn: () => publishApi.list(1, 20, { platform: platformFilter || undefined, status: statusFilter || undefined }),
 });

 // Retry a FAILED target from history. The backend resets it to QUEUED with
 // a fresh 3-attempt cycle (total cap 9 attempts across all retries), so
 // this works even after the original attempts were exhausted.
 const retryMutation = useMutation({
 mutationFn: ({ postId, targetId }: { postId: string; targetId: string }) =>
 publishApi.retry(postId, targetId),
 onSuccess: (_data, { targetId }) => {
 setRetryErrors((prev) => ({ ...prev, [targetId]: '' }));
 queryClient.invalidateQueries({ queryKey: ['posts'] });
 },
 onError: (err, { targetId }) => {
 setRetryErrors((prev) => ({ ...prev, [targetId]: getErrorMessage(err) }));
 },
 });

 return (
 <div className="space-y-8">
 <motion.h1
 initial={{ opacity: 0, y: 20 }}
 animate={{ opacity: 1, y: 0 }}
 transition={{ duration: 0.5 }}
 className="text-3xl font-bold text-white"
 >
 Publish History
 </motion.h1>

 <div className="flex gap-4">
 <select value={platformFilter} onChange={(e) => setPlatformFilter(e.target.value)}
 className="rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground">
 <option value="">All platforms</option>
 {['DISCORD', 'DEVTO', 'TELEGRAM', 'BLUESKY', 'TWITTER', 'LINKEDIN', 'MASTODON', 'WORDPRESS', 'TWITTER_COOKIE', 'FACEBOOK', 'INSTAGRAM', 'YOUTUBE', 'THREADS'].map((p) => (
 <option key={p} value={p}>{p}</option>
 ))}
 </select>
 <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}
 className="rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground">
 <option value="">All statuses</option>
 {['QUEUED', 'PUBLISHING', 'SUCCESS', 'FAILED', 'SKIPPED'].map((s) => (
 <option key={s} value={s}>{s}</option>
 ))}
 </select>
 </div>

 {isLoading ? (
 <div className="text-muted-foreground">Loading history…</div>
 ) : data && data.items.length > 0 ? (
 <div className="space-y-4">
 {data.items.map((item, i) => (
 <motion.div key={item.post.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: i * 0.05 }}>
 <Card className="shadow-sm">
 <CardContent className="pt-6">
 <div className="mb-3 flex items-center justify-between">
 <span className="text-sm text-muted-foreground">{new Date(item.post.createdAt).toLocaleString()}</span>
 <span className="text-xs text-muted-foreground">Post ID: {item.post.id}</span>
 </div>
 <div className="space-y-2">
 {item.post.targets.map((target) => (
 <div key={target.id} className="rounded-lg bg-card px-3 py-2">
 <div className="flex items-center justify-between">
 <div className="flex items-center gap-3">
 <span className={`rounded-md px-2 py-0.5 text-xs font-mono ${statusConfig[target.status] ?? statusConfig.QUEUED}`}>
 {target.status}
 </span>
 <span className="text-sm font-medium text-white">{target.platform}</span>
 {typeof target.attempts === 'number' && target.attempts > 0 && (
 <span className="text-xs text-muted-foreground" title="Total attempts across all retries">
 ×{target.attempts}
 </span>
 )}
 </div>
 <div className="flex items-center gap-3">
 {target.error && (
 <span className="max-w-xs truncate text-xs text-destructive" title={target.error}>
 {target.error}
 </span>
 )}
 {target.platformPostUrl && (
 <a href={target.platformPostUrl} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline">View →</a>
 )}
 {target.status === 'FAILED' && (
 <Button
 size="sm"
 variant="outline"
 className="h-7 px-3 text-xs hover:bg-primary/10 hover:text-primary"
 disabled={retryMutation.isPending && retryMutation.variables?.targetId === target.id}
 onClick={() =>
 retryMutation.mutate({ postId: item.post.id, targetId: target.id })
 }
 >
 {retryMutation.isPending && retryMutation.variables?.targetId === target.id
 ? 'Retrying…'
 : 'Retry'}
 </Button>
 )}
 </div>
 </div>
 {retryErrors[target.id] && (
 <p className="mt-1 text-xs text-destructive">{retryErrors[target.id]}</p>
 )}
 </div>
 ))}
 </div>
 </CardContent>
 </Card>
 </motion.div>
 ))}
 </div>
 ) : (
 <Card className="border-dashed bg-secondary">
 <CardContent className="pt-6 text-center">
 <p className="text-lg text-muted-foreground">No publishes yet</p>
 <p className="text-sm text-muted-foreground">Create a Post Card and amplify it to see history here.</p>
 </CardContent>
 </Card>
 )}
 </div>
 );
}
