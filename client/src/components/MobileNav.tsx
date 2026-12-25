import { ClipboardList, MessageSquare, Radio, Sparkles, Target } from 'lucide-react';

export type MobileTab = 'live' | 'scorecard' | 'predict' | 'chat' | 'ask';

interface MobileNavProps {
  active: MobileTab;
  onChange: (tab: MobileTab) => void;
  unreadChat: number;
}

const ITEMS: Array<{ id: MobileTab; label: string; icon: typeof Radio }> = [
  { id: 'live', label: 'Live', icon: Radio },
  { id: 'scorecard', label: 'Scorecard', icon: ClipboardList },
  { id: 'predict', label: 'Predict', icon: Target },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', icon: Sparkles },
];

export function MobileNav({ active, onChange, unreadChat }: MobileNavProps) {
  return (
    <nav
      aria-label="Primary mobile navigation"
      className="fixed bottom-0 inset-x-0 z-40 lg:hidden border-t border-slate-800/90 bg-[#070b14]/95 backdrop-blur-xl pb-safe"
    >
      <div className="grid grid-cols-5">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-2.5 text-[10px] font-semibold transition cursor-pointer ${
                isActive ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {isActive && (
                <span className="absolute top-0 h-0.5 w-8 rounded-full bg-emerald-400" aria-hidden="true" />
              )}
              <div className="relative">
                <Icon className="h-5 w-5" aria-hidden="true" />
                {item.id === 'chat' && unreadChat > 0 && !isActive && (
                  <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 text-[9px] font-extrabold text-slate-950">
                    {unreadChat > 9 ? '9+' : unreadChat}
                  </span>
                )}
              </div>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
