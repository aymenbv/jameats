'use client';

import React from 'react';
import { motion } from 'framer-motion';

export interface ProductCardProps {
    id: string;
    name: string;
    description: string;
    price: number;
    imageUrl: string;
    category?: string;
    onAddToCart?: (id: string) => void;
}

/**
 * ProductCard Component
 * Implements Glassmorphism design with Tailwind CSS and Framer Motion animations.
 */
export function ProductCard({
    id,
    name,
    description,
    price,
    imageUrl,
    category,
    onAddToCart
}: ProductCardProps) {
    return (
        <motion.div
            className="relative flex w-full max-w-sm flex-col overflow-hidden rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 shadow-xl transition-colors hover:bg-white/20"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            whileHover={{ y: -8, scale: 1.02, boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.2), 0 10px 10px -5px rgba(0, 0, 0, 0.1)" }}
            transition={{ duration: 0.4, ease: 'easeOut' }}
        >
            {/* Image Container with inner scale on hover */}
            <div className="relative h-56 w-full overflow-hidden">
                <motion.img
                    src={imageUrl}
                    alt={name}
                    className="h-full w-full object-cover"
                    whileHover={{ scale: 1.1 }}
                    transition={{ duration: 0.6, ease: 'easeOut' }}
                />
                {/* Category Badge - minimal glass style */}
                {category && (
                    <div className="absolute top-4 left-4 rounded-full bg-black/40 backdrop-blur-md px-3 py-1 text-xs font-medium tracking-wide text-white border border-white/10 shadow-sm">
                        {category}
                    </div>
                )}
            </div>

            {/* Card Content Area */}
            <div className="flex flex-1 flex-col p-5">
                <h3 className="text-xl font-bold tracking-tight text-white drop-shadow-sm">
                    {name}
                </h3>
                <p className="mt-2 flex-1 text-sm text-white/70 line-clamp-2 leading-relaxed">
                    {description}
                </p>

                {/* Footer: Price & Action */}
                <div className="mt-5 flex items-center justify-between">
                    <span className="text-2xl font-bold text-white drop-shadow-md">
                        ${price.toFixed(2)}
                    </span>
                    <motion.button
                        whileTap={{ scale: 0.95 }}
                        whileHover={{ scale: 1.05, backgroundColor: "rgba(255, 255, 255, 0.3)" }}
                        onClick={() => onAddToCart?.(id)}
                        className="flex items-center justify-center rounded-xl bg-white/20 px-5 py-2.5 text-sm font-semibold text-white backdrop-blur-sm border border-white/30 shadow-sm transition-colors"
                    >
                        Add to Cart
                    </motion.button>
                </div>
            </div>
        </motion.div>
    );
}
