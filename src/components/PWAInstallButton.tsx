import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'header' }) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    if (variant === 'card') {
      return (
        <div className="rounded-xl bg-teal-50 border border-teal-200 px-3.5 py-2.5 text-xs text-teal-900">
          Mizan Health is running in installed standalone app mode.
        </div>
      );
    }
    return null;
  }

  if (variant === 'card') {
    return (
      <div className="space-y-3">
        <button
          type="button"
          onClick={async () => {
            if (isInstallable) {
              await install();
            } else {
              setShowGuideModal(true);
            }
          }}
          className="w-full min-h-[48px] px-4 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-xl flex items-center justify-center gap-2 transition-colors"
        >
          <Download className="w-4 h-4" />
          <span>{isInstallable ? 'Install App on Device' : 'Install App (Android / iOS)'}</span>
        </button>
        <p className="text-xs text-slate-600 leading-relaxed">
          {isInstallable
            ? 'Ready for instant 1-tap home screen installation as "MizanHealth" with offline caching.'
            : isInIframe
            ? 'Inside the AI Studio preview frame, browsers block direct install. Publish/Share the app in AI Studio first, then open that Shared link in Chrome to tap Install App.'
            : isIOS
            ? 'Tap Install App to view Safari Add to Home Screen steps.'
            : 'In Chrome on Android, tap the menu (⋮) and choose "Install app" or "Add to Home screen" to add MizanHealth to your phone.'}
        </p>

        {showGuideModal && (
          <InstallGuideModal isIOS={isIOS} isInIframe={isInIframe} onClose={() => setShowGuideModal(false)} />
        )}
      </div>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="min-h-[40px] px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-xl whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuideModal(true)}
          className="min-h-[40px] px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-xl whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors"
        >
          <Smartphone className="w-3.5 h-3.5" />
          <span>Install on iOS</span>
        </button>

        {showGuideModal && (
          <InstallGuideModal isIOS={true} isInIframe={isInIframe} onClose={() => setShowGuideModal(false)} />
        )}
      </>
    );
  }

  return null;
};

const InstallGuideModal: React.FC<{ isIOS: boolean; isInIframe: boolean; onClose: () => void }> = ({
  isIOS,
  isInIframe,
  onClose,
}) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
    <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-6 shadow-xl space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold text-slate-900">
          {isIOS ? 'Install on iPhone / iPad' : 'Install Mizan Health App'}
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-900"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      {isIOS ? (
        <ol className="text-sm text-slate-600 space-y-2 list-decimal pl-5">
          <li>Open this page directly in Safari (not inside an embedded frame).</li>
          <li>
            Tap the <strong className="text-slate-900">Share</strong> button in the Safari toolbar.
          </li>
          <li>
            Scroll down and tap <strong className="text-slate-900">Add to Home Screen</strong>.
          </li>
        </ol>
      ) : (
        <ol className="text-sm text-slate-600 space-y-2 list-decimal pl-5">
          {isInIframe && (
            <li>
              Open your <strong className="text-slate-900">Shared App URL</strong> directly in Android Chrome outside the preview frame.
            </li>
          )}
          <li>
            Tap the Chrome menu (<strong className="text-slate-900">⋮</strong>) in the top-right corner.
          </li>
          <li>
            Tap <strong className="text-slate-900">Install app</strong> or{' '}
            <strong className="text-slate-900">Add to Home screen</strong>.
          </li>
        </ol>
      )}
      <button
        type="button"
        onClick={onClose}
        className="w-full min-h-[44px] rounded-xl bg-teal-700 hover:bg-teal-800 text-sm font-medium text-white transition-colors"
      >
        Got it
      </button>
    </div>
  </div>
);
