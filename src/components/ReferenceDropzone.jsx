import { useRef, useState } from 'react';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** Character reference image picker (drop or click). Props: image {name,dataUrl,base64,mimeType}|null, onPick(image), onClear() */
export default function ReferenceDropzone({ image, onPick, onClear }) {
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const input = useRef(null);

  const read = (file) => {
    setError('');
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) {
      setError('Use a PNG, JPEG or WebP image.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError('That image is over 10 MB. Use a smaller one.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      onPick({ name: file.name, dataUrl, base64: dataUrl.split(',')[1] || '', mimeType: file.type });
    };
    reader.onerror = () => setError('Could not read that file.');
    reader.readAsDataURL(file);
  };

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            input.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          read(e.dataTransfer.files?.[0]);
        }}
        aria-label="Character reference image. Drop a file or press Enter to choose one."
        className={`flex min-h-[5.5rem] cursor-pointer items-center justify-center gap-3 rounded-xl border border-dashed p-3 text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${
          over ? 'border-amber-500/60 bg-amber-500/5' : 'border-[#27272a] bg-[#09090b] hover:border-zinc-600'
        }`}
      >
        {image ? (
          <>
            <img src={image.dataUrl} alt="Character reference preview" className="h-16 w-16 rounded-lg object-cover" />
            <div className="min-w-0 text-left">
              <p className="truncate text-sm text-zinc-200">{image.name}</p>
              <p className="text-[13px] text-zinc-500">Click or drop another image to replace it.</p>
            </div>
          </>
        ) : (
          <div>
            <p className="text-sm text-zinc-300">Drop a character reference image, or click to choose</p>
            <p className="mt-0.5 text-[13px] text-zinc-500">PNG, JPEG or WebP, up to 10 MB</p>
          </div>
        )}
      </div>
      <input
        id="ref-character-image"
        name="ref-character-image"
        aria-label="Character reference image file"
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          read(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {image && (
        <button type="button" onClick={onClear} className="mt-1.5 text-[13px] text-zinc-500 hover:text-rose-400">Remove image</button>
      )}
      {error && <p className="mt-1.5 text-[13px] text-rose-400" role="alert">{error}</p>}
    </div>
  );
}
