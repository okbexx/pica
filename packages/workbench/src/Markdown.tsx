import { memo, type ReactNode } from 'react';
import { api, useDesk } from './ui.tsx';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import highlight from 'rehype-highlight';
function ExternalLink({ url, children }: { url?: string | undefined; children: ReactNode }) {
  const { report } = useDesk();
  if (!url || !/^https?:\/\//i.test(url)) return <span>{children}</span>;
  return (
    <a
      href={url}
      className="wb-link"
      rel="noreferrer"
      onClick={(e) => {
        e.preventDefault();
        api.desktop.openExternal(url).catch(report);
      }}
    >
      {children}
    </a>
  );
}
export default memo(({ text }: { text: string }) => (
  <div className="wb-prose">
    <Markdown
      remarkPlugins={[gfm]}
      rehypePlugins={[highlight]}
      components={{
        img: ({ alt }) => <span>{alt}</span>,
        a: ({ children, href }) => <ExternalLink url={href}>{children}</ExternalLink>,
        input: ({ checked }) => <span>{checked ? '☑' : '☐'}</span>,
      }}
    >
      {text}
    </Markdown>
  </div>
));
