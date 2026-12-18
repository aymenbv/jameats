'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { WifiOff, RefreshCcw } from 'lucide-react';

export default function OfflinePage() {
    const [isOnline, setIsOnline] = useState(false);
    const [retryMessage, setRetryMessage] = useState<string | null>(null);

    useEffect(() => {
        const updateOnlineState = () => {
            const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
            setIsOnline(online);
            if (online) {
                setRetryMessage(null);
            }
        };
        updateOnlineState();
        window.addEventListener('online', updateOnlineState);
        window.addEventListener('offline', updateOnlineState);
        return () => {
            window.removeEventListener('online', updateOnlineState);
            window.removeEventListener('offline', updateOnlineState);
        };
    }, []);

    const handleRetry = () => {
        if (typeof window === 'undefined') return;
        if (typeof navigator !== 'undefined' && navigator.onLine) {
            setRetryMessage(null);
            window.location.assign('/');
            return;
        }
        setRetryMessage('ما زلت غير متصل بالإنترنت. تحقق من الاتصال ثم أعد المحاولة.');
    };

    return (
        <div className="min-h-screen flex flex-col items-center justify-center bg-[var(--background)] text-[var(--text-primary)] px-4">
            <motion.div
                className="max-w-md w-full flex flex-col items-center justify-center text-center space-y-8 bg-[var(--surface)]/85 backdrop-blur-xl border border-[var(--border)] p-10 rounded-3xl shadow-[var(--shadow-lg)]"
                initial={{ opacity: 0, scale: 0.9, y: 30 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 0.6, ease: "easeOut" }}
            >
                {/* Animated Icon Container */}
                <motion.div
                    animate={{
                        y: [-5, 5, -5],
                    }}
                    transition={{
                        duration: 4,
                        ease: "easeInOut",
                        repeat: Infinity,
                        repeatType: "reverse",
                    }}
                    className="relative inline-flex items-center justify-center p-6 rounded-full bg-red-500/10 text-[var(--error)] shadow-inner"
                >
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: [0.5, 1, 0.5] }}
                        transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
                        className="absolute inset-0 rounded-full border border-[var(--error)]/25"
                    />
                    <WifiOff size={48} strokeWidth={1.5} />
                </motion.div>

                {/* Text Content */}
                <div className="space-y-3">
                    <motion.h1
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.5, delay: 0.2 }}
                        className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]"
                    >
                        عذراً، يبدو أنك فقدت الاتصال!
                    </motion.h1>
                    <motion.p
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.5, delay: 0.3 }}
                        className="text-[var(--text-secondary)] text-sm sm:text-base px-2"
                    >
                        لا يمكننا الوصول إلى الخوادم في الوقت الحالي. يرجى التحقق من اتصالك بالإنترنت والمحاولة مرة أخرى.
                    </motion.p>
                    {isOnline && (
                        <motion.p
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            role="status"
                            className="text-xs sm:text-sm font-medium text-[var(--success-text)]"
                        >
                            عاد الاتصال بالإنترنت. اضغط على «إعادة المحاولة» للمتابعة.
                        </motion.p>
                    )}
                    {retryMessage && (
                        <p role="alert" className="text-xs sm:text-sm font-medium text-[var(--warning-text)]">
                            {retryMessage}
                        </p>
                    )}
                </div>

                {/* Retry Button */}
                <motion.button
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.5, delay: 0.4 }}
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={handleRetry}
                    className="group relative flex items-center justify-center gap-2 w-full sm:w-auto overflow-hidden rounded-xl bg-[var(--primary)] px-8 py-3.5 text-sm font-semibold text-[var(--on-primary)] shadow-lg transition-all hover:bg-[var(--primary-dark)] hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:ring-offset-2 focus:ring-offset-[var(--background)]"
                >
                    <span className="relative z-10">إعادة المحاولة</span>
                    <motion.div
                        className="relative z-10"
                        whileHover={{ rotate: 180 }}
                        transition={{ duration: 0.4 }}
                    >
                        <RefreshCcw size={18} strokeWidth={2} />
                    </motion.div>
                </motion.button>
            </motion.div>
        </div>
    );
}
