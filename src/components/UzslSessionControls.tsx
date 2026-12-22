import { Link } from 'react-router-dom';
import type { useUzslSession } from '../hooks/useUzslSession';
import { UZSL_SERVER } from '../services/uzslInference';

export function UzslSessionControls({ session }: { session: ReturnType<typeof useUzslSession> }) {
  return (
    <div className="card p-4 sm:p-5 space-y-3 min-w-0" aria-labelledby="uzsl-provider">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display font-bold text-lg" id="uzsl-provider">
          UzSL · {session.classIds.length} ta alohida ishora
        </h3>
        <Link className="text-lime underline text-sm" to="/uzsl-clip">
          Bitta ishorani to‘liq tekshirish
        </Link>
        <Link className="text-lime underline text-sm" to="/uzsl-research">
          Tajriba · 1 456 ta model yorlig‘i
        </Link>
      </div>
      {session.mode ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 text-sm break-words" role="status">
            <p className="font-semibold">{session.mode === 'browser' ? 'Qurilmada' :
              'Nuqtalar yuboriladigan server · ' + UZSL_SERVER?.url}</p>
            <p className={session.state === 'error' ? 'text-pink' : 'text-white/75'}>{session.detail}</p>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={session.stop}>
            {session.mode === 'server' ? 'Uzatishni to‘xtatish' : 'To‘xtatish'}
          </button>
        </div>
      ) : (
        <>
          <p className="text-sm text-white/75">
            Kamerani yoqish uchun usulni tanlang. Video brauzerda qoladi. MediaPipe jsDelivr orqali yuklanadi.
          </p>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <button type="button" className="btn btn-accent" onClick={() => session.select({ mode: 'browser' })}>
                Qurilmada tanish
              </button>
              <p className="text-caption text-white/70">
                GitHub’dan 7,1 MB model yuklanadi. Yuz, qo‘l va tana nuqtalari qurilmada qoladi.
              </p>
              <details className="text-caption text-white/70">
                <summary className="cursor-pointer underline">Model faylini ochish</summary>
                <input aria-label="best_model.pth" className="mt-2 block w-full" type="file" accept=".pth"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) session.select({ mode: 'browser', file });
                  }} />
              </details>
            </div>
            {UZSL_SERVER && <div className="space-y-2 min-w-0">
              <button type="button" className="btn btn-outline" onClick={() => session.select({ mode: 'server' })}>
                {UZSL_SERVER.local ? 'Mahalliy serverga ulanish' : 'Serverga yuborishga roziman'}
              </button>
              <p className="text-caption text-white/70 break-words">
                Faqat shu seansda yuz, qo‘l va tana nuqtalari <strong>{UZSL_SERVER.url}</strong> manziliga yuboriladi.
              </p>
            </div>}
          </div>
        </>
      )}
    </div>
  );
}
