import React, { useEffect, useState } from 'react';
import { ExternalLink, Globe, Link2, Trash2 } from 'lucide-react';
import { extractHostLabel, isSafeHttpUrl } from '../lib/linkPreviewClient';

interface LinkPreviewCardProps {
  url: string;
  title?: string;
  description?: string;
  image?: string;
  siteName?: string;
  compact?: boolean;
  onRemove?: () => void;
  removing?: boolean;
}

export const LinkPreviewCard: React.FC<LinkPreviewCardProps> = ({
  url,
  title,
  description,
  image,
  siteName,
  compact = false,
  onRemove,
  removing = false,
}) => {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [image, url]);

  if (!isSafeHttpUrl(url)) {
    return null;
  }

  const host = extractHostLabel(url);
  const displaySite = (siteName || host).trim();
  const displayTitle = (title || host).trim();
  const displayDescription = (description || '').trim();
  const safeImage = image && isSafeHttpUrl(image) && !imageFailed ? image : '';

  return (
    <div className="relative group rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 overflow-hidden shadow-xs hover:border-teal-400 dark:hover:border-teal-600 hover:shadow-sm transition-all">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-inset"
      >
        {safeImage ? (
          <div
            className={`w-full bg-slate-100 dark:bg-slate-800 overflow-hidden ${
              compact ? 'aspect-[16/8] max-h-40' : 'aspect-[1.91/1] max-h-52'
            }`}
          >
            <img
              src={safeImage}
              alt={displayTitle}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImageFailed(true)}
              className="w-full h-full object-cover group-hover:scale-[1.015] transition-transform duration-300"
            />
          </div>
        ) : (
          <div className="px-3.5 py-2.5 bg-gradient-to-r from-slate-100 via-slate-50 to-teal-50/40 dark:from-slate-800/80 dark:via-slate-800/40 dark:to-teal-950/30 flex items-center gap-2 text-slate-500 dark:text-slate-400">
            <div className="w-7 h-7 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-teal-700 dark:text-teal-400 shrink-0">
              <Globe className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate">
                {host}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {url}
              </p>
            </div>
          </div>
        )}

        <div
          className={`bg-slate-50/90 dark:bg-slate-950/80 border-t border-slate-200/80 dark:border-slate-800 ${
            compact ? 'px-3 py-2.5' : 'px-3.5 py-3'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
              <Link2 className="w-3 h-3 text-teal-600 dark:text-teal-400 shrink-0" />
              <span className="truncate">{displaySite}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-teal-700 dark:text-teal-400 shrink-0 group-hover:underline">
              <span>Buka</span>
              <ExternalLink className="w-3 h-3" />
            </span>
          </div>

          <p
            className={`font-bold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2 group-hover:text-teal-700 dark:group-hover:text-teal-300 transition-colors ${
              compact ? 'text-xs' : 'text-xs sm:text-sm'
            }`}
          >
            {displayTitle}
          </p>

          {displayDescription && (
            <p className="mt-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-2">
              {displayDescription}
            </p>
          )}
        </div>
      </a>

      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onRemove();
          }}
          disabled={removing}
          aria-label="Hapus lampiran tautan"
          title="Hapus lampiran tautan"
          className="absolute top-2 right-2 z-10 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-rose-200 dark:border-rose-800 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
        >
          <Trash2 className="w-3 h-3" />
          <span>{removing ? 'Menghapus...' : 'Hapus'}</span>
        </button>
      )}
    </div>
  );
};
