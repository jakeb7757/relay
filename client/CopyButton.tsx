import {useEffect,useRef,useState} from 'react';

export function CopyButton({value, label = 'Copy'}: {value: string; label?: string}) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(value);
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
    timer.current = setTimeout(() => setStatus('idle'), 2000);
  }

  return (
    <span className="copy-control">
      <button type="button" className="copy-button" onClick={() => void copy()} disabled={!value}>
        {status === 'copied' ? 'Copied' : status === 'failed' ? 'Copy failed' : label}
      </button>
      <span className="visually-hidden" role="status" aria-live="polite">
        {status === 'copied' ? 'Copied to clipboard' : status === 'failed' ? 'Could not copy to clipboard' : ''}
      </span>
    </span>
  );
}
