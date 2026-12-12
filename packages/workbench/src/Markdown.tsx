import { memo } from 'react';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import highlight from 'rehype-highlight';
export default memo(({ text }: { text: string }) => (
  <div className="wb-prose">
    <Markdown
      remarkPlugins={[gfm]}
      rehypePlugins={[highlight]}
      components={{
        img: ({ alt }) => <span>{alt}</span>,
        a: ({ children, href }) => (
          <span title={href} className="wb-link">
            {children}
          </span>
        ),
        input: ({ checked }) => <span>{checked ? '☑' : '☐'}</span>,
      }}
    >
      {text}
    </Markdown>
  </div>
));
