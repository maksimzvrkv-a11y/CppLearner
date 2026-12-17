import React from 'react';

export function SettingsSection({
  icon: Icon,
  title,
  children,
  testId
}: {
  icon: React.ComponentType<{ size?: string | number; className?: string }>;
  title: string;
  children: React.ReactNode;
  testId?: string;
}): React.JSX.Element {
  return (
    <section className="rounded-2xl border border-border bg-surface-2/40 p-4" data-testid={testId}>
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-fg">
        <Icon size={16} className="text-accent" /> {title}
      </div>
      {children}
    </section>
  );
}
