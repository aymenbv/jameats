'use client'

import { useParams } from 'next/navigation'
import Image from 'next/image'
import Link from 'next/link'
import { useCartStore } from '@/lib/stores'
import { sampleRestaurants } from '@/components/RestaurantCard'
import { useEffect, useRef } from 'react'
import gsap from 'gsap'
import { ArrowRight, Star, Clock, MapPin, Plus, ShoppingBag } from 'lucide-react'

const MENU_ITEMS = [
    {
        id: '1',
        name: 'شاورما اللحم الفاخر',
        description: 'خبز صاج مخبوز طازجاً، ثومية الوصفة السرية، مخلل، وبطاطا مقرمشة',
        price: 300,
        image: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBx76ny_IWdxFm2vyeJnRfyk9KrUuyUdrk0toJ4xjrmJBiEt3UVHcyE83EWRykShbCoW1HjOEBDnGb30cxPNfFWBoP5ehebEVAklozl7L9gvBd5N-JuX6MKQzyresnvp_bgO5Acu8-oDjKOmqp5VGHYK9olHdWKICK4yk_m1yzbmEVwV2GXiq3HGRhTR0qjgjIeL3IFDhYAgNLWUjSJX9AoHH8tQamt1eGNm1hwJ_WDVvJF0RpQmNFP2yuImhZzG-87y_SJKRDBGmg',
        category: 'Saj'
    },
    {
        id: '2',
        name: 'طبق الميكست الملكي',
        description: 'شاورما، شيش طاووق منقوع لـ24 ساعة، وكباب اللحم البقري',
        price: 950,
        image: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBc0NFeB3GbETCo77KsiJAQhrfwKGKK4bz1Fu-0kD4LJqTy9jXcFmSJiTb372BNjrcyGNIDoIXhSQS549IwjLsIBP9lNwpJaANH2wjyUuetRVf8t9Xb_n0sSibI9VTM6XlR4ssehn-cq91FkA8TQgQ-BqkWziw_SJcfUPeqGp2ECyevOzRYiIPyNK9xnF3f1CUdGFAvDjbEiw98mCtnnFAyPgwSjZVLjxCibRkf7M1yYO3Oq2oBF1fBQgFJUYpqijtATUVLoRiOIwg',
        category: 'Platters'
    },
    {
        id: '3',
        name: 'برغر كلاسيك النخبة',
        description: 'لحم بقري محلي، جبن شيدر معتق، صوص الدار الخاص',
        price: 450,
        image: 'https://lh3.googleusercontent.com/aida-public/AB6AXuC553dAEcK3J5lFBMoTnb5ZDcjR6TkYfLOzz0lutJSbx-lkteTI_eojDwxqJwD2-MTENw1_-D7JEya197RMlhmT1SwHaYRooTrEuqmjI4dPUxMisDtLlP-zdjjGDHVHc6Mr8Kw0OqUxgu0--EUcGkJ1O4T2rZi2mBSEpfDJR2eEXXWf8aOrF8D9GU81Lxtw5hgRdN15fVfLZrGvPmiaT9TlVFvuwWuYseWCAxyh8uhLR_B3IRRJvFUdOp6ZwriutXlR-GXwZklIyuQ',
        category: 'Burgers'
    },
    {
        id: '4',
        name: 'بيتزا مارغريتا نابولي',
        description: 'صلصة طماطم نابولي الاصلية، موزاريلا بافلو، ريحان مقطوف يدوياً',
        price: 600,
        image: 'https://lh3.googleusercontent.com/aida-public/AB6AXuC2R9pOrWT8eoFkaTCbIDRakRDFYhTu28S7Al4ANeaIwnWETtEfmq7jJuNTPCVS6yq6KpM-xu_shFTM-iEJXB6VViB0K8VSPpOe9a7SI3QL0_Aq74CuQH4WpHBlFXnsvEhVP_FAXcDT3UfiMH-b9k-VqEKhaa8dgw7HQChh4sHfZZgo5KW5sfoTrsyRE2Rv-zL29hUMspPmiv4ZYURQp2iQWYUfUg8fVSCyUNUAAuOg2gDwvoDzoELc3yQFfpaNKgr0kcdedqQZ_S0',
        category: 'Pizza'
    }
]

export default function RestaurantPage() {
    const params = useParams()
    const addItem = useCartStore(state => state.addItem)
    const cartTotal = useCartStore(state => state.getTotal())
    const itemCount = useCartStore(state => state.getItemCount())

    const heroRef = useRef<HTMLDivElement>(null)
    const menuRef = useRef<HTMLDivElement>(null)

    const restaurant = sampleRestaurants.find(r => r.id === params.id) || sampleRestaurants[0]

    useEffect(() => {
        // Hero Parallax Setup
        const ctx = gsap.context(() => {
            gsap.fromTo('.hero-img',
                { scale: 1.1 },
                { scale: 1, duration: 1.5, ease: 'power2.out' }
            )
            gsap.fromTo('.hero-content',
                { opacity: 0, y: 30 },
                { opacity: 1, y: 0, duration: 0.8, delay: 0.2, ease: 'power3.out' }
            )

            // Stagger menu entrance
            gsap.fromTo('.menu-item',
                { opacity: 0, y: 20 },
                { opacity: 1, y: 0, duration: 0.6, stagger: 0.1, ease: 'power3.out', delay: 0.4 }
            )
        })
        return () => ctx.revert()
    }, [])

    return (
        <div className="bg-[var(--background)] min-h-screen max-w-7xl mx-auto">
            <div>
                {/* Hero Section Cinematic */}
                <div ref={heroRef} className="relative h-[35vh] lg:h-[45vh] w-full overflow-hidden rounded-b-[3rem] shadow-[var(--shadow-lg)]">
                    <Image
                        src={restaurant.image_url || 'https://lh3.googleusercontent.com/aida-public/AB6AXuBc0NFeB3GbETCo77KsiJAQhrfwKGKK4bz1Fu-0kD4LJqTy9jXcFmSJiTb372BNjrcyGNIDoIXhSQS549IwjLsIBP9lNwpJaANH2wjyUuetRVf8t9Xb_n0sSibI9VTM6XlR4ssehn-cq91FkA8TQgQ-BqkWziw_SJcfUPeqGp2ECyevOzRYiIPyNK9xnF3f1CUdGFAvDjbEiw98mCtnnFAyPgwSjZVLjxCibRkf7M1yYO3Oq2oBF1fBQgFJUYpqijtATUVLoRiOIwg'}
                        alt={restaurant.name}
                        fill
                        className="hero-img object-cover origin-center"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0D0D12]/90 via-[#0D0D12]/40 to-transparent" />

                    {/* Back button */}
                    <div className="absolute top-6 left-6 z-20">
                        <Link href="/" className="bg-[#0D0D12]/40 backdrop-blur-md p-3 rounded-full text-white inline-flex hover:bg-[#0D0D12]/60 transition-colors border border-white/10 hover:scale-105 active:scale-95">
                            <ArrowRight size={20} />
                        </Link>
                    </div>

                    {/* Content */}
                    <div className="hero-content absolute bottom-0 w-full p-8 text-white z-10">
                        <h1 className="text-4xl font-bold font-drama italic tracking-tight mb-3 drop-shadow-md">{restaurant.name}</h1>
                        <div className="flex flex-wrap items-center gap-3 text-xs font-bold uppercase tracking-widest text-white/90">
                            <span className="flex items-center gap-1.5 bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/20">
                                <Star size={14} className="text-[#CC5833] fill-[#CC5833]" />
                                {(restaurant as any).rating || 4.5}
                            </span>
                            <span className="flex items-center gap-1.5 bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/20">
                                <Clock size={14} />
                                {(restaurant as any).pickup_time || 15} دقيقة
                            </span>
                            <span className="flex items-center gap-1.5 bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/20">
                                <MapPin size={14} />
                                1.2 كم
                            </span>
                        </div>
                    </div>
                </div>

                {/* Categories - Sticky */}
                <div className="sticky top-0 z-20 glass px-6 py-4 border-b border-[var(--border-light)] transform-gpu">
                    <div className="flex gap-2 mb-1 overflow-x-auto no-scrollbar">
                        {['الكل', 'وجبات النخبة', 'مقبلات متميزة', 'مشروبات غنية'].map((cat, idx) => (
                            <button
                                key={idx}
                                className={`px-5 py-2.5 rounded-full text-xs font-bold whitespace-nowrap transition-all duration-300 ${idx === 0
                                    ? 'bg-[var(--text-primary)] text-[var(--background)] shadow-md'
                                    : 'bg-[var(--surface)] text-[var(--text-secondary)] border border-[var(--border)] hover:border-[var(--text-primary)] hover:text-[var(--text-primary)]'
                                    }`}
                            >
                                {cat}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Menu Layout */}
                <div ref={menuRef} className="px-6 py-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                    {MENU_ITEMS.map((item) => (
                        <div key={item.id} className="menu-item card p-4 flex gap-4 group transition-all duration-300 hover:shadow-[var(--shadow-md)] hover:-translate-y-1 hover:border-[var(--primary-light)]">
                            <div className="relative w-28 h-28 rounded-[1.5rem] overflow-hidden shrink-0 border border-[var(--border)] shadow-sm">
                                <Image src={item.image} alt={item.name} fill className="object-cover transition-transform duration-700 group-hover:scale-110" />
                            </div>

                            <div className="flex-1 min-w-0 py-1 flex flex-col justify-between">
                                <div>
                                    <h3 className="font-bold text-lg font-drama tracking-tight text-[var(--text-primary)] group-hover:text-[var(--primary)] transition-colors line-clamp-1">{item.name}</h3>
                                    <p className="text-[11px] font-medium leading-loose text-[var(--text-muted)] line-clamp-2 mt-1 pr-1">{item.description}</p>
                                </div>
                                <div className="flex items-end justify-between mt-2">
                                    <p className="font-bold text-base text-[var(--primary)] font-drama" dir="ltr">{item.price} DZD</p>
                                    <button
                                        onClick={() => addItem({
                                            id: item.id,
                                            restaurant_id: '1',
                                            name: item.name,
                                            price_da: item.price,
                                            category: item.category,
                                            available: true
                                        })}
                                        className="bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)] w-9 h-9 rounded-full flex items-center justify-center transition-all duration-300 hover:bg-[var(--primary)] hover:text-white hover:border-[var(--primary)] hover:scale-110 active:scale-95 shadow-sm"
                                    >
                                        <Plus size={18} strokeWidth={3} />
                                    </button>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    )
}
