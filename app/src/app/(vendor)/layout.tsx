export default function VendorLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <div className="min-h-screen w-full bg-[var(--background)] text-[var(--text-primary)]">
            {children}
        </div>
    );
}
