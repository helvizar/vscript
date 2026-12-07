import { Suspense, lazy } from 'react';
import MotionPromptCard from './MotionPromptCard.jsx';
import ShortFormStudio from './ShortFormStudio.jsx';

const VideoRenderer = lazy(() => import('./VideoRenderer.jsx'));

// Episode Studio > TikTok & IG Studio (60% / 40%).
// Thin wrapper composing ShortFormStudio with the lazy-loaded 9:16 Video Renderer and AI Motion Prompt card.
// Props: draft, setDraft(fn), episode (active, optional source), notify, hasKey, onSendToRecording(shortEpisode)

export default function TikTokStudioTab(props) {
  return (
    <ShortFormStudio
      {...props}
      extraSections={({ out, est }) => (
        <>
          <Suspense
            fallback={
              <div
                role="status"
                className="rounded-xl border border-[#27272a] bg-[#121215] px-4 py-6 text-center text-sm text-zinc-400"
              >
                Loading 9:16 Video Renderer...
              </div>
            }
          >
            <VideoRenderer hook={out.hook} body={out.body} estSeconds={est.seconds} notify={props.notify} />
          </Suspense>
          <MotionPromptCard body={out.body} hasKey={props.hasKey} notify={props.notify} />
        </>
      )}
    />
  );
}
