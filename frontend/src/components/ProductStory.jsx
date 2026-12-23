import Markdown from 'react-markdown';

// A product's story, written in markdown in the dashboard:
//   ### Subheading
//   A paragraph.
//   - **Label:** a bullet point with a bold label
// Headings of any level show as the same dark green subheading. Raw HTML in the text is ignored.

function Heading({ children }) {
  return <h3 className="mt-6 sm:mt-8 mb-2 sm:mb-3 first:mt-0 text-lg sm:text-xl leading-snug font-black tracking-tight text-emerald-900">{children}</h3>;
}

const components = {
  h1: Heading,
  h2: Heading,
  h3: Heading,
  h4: Heading,
  h5: Heading,
  h6: Heading,
  p: ({ children }) => <p className="my-3 sm:my-4 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-4 sm:my-5 list-disc space-y-2 sm:space-y-3 pl-4 sm:pl-5 marker:text-emerald-600">{children}</ul>,
  ol: ({ children }) => <ol className="my-4 sm:my-5 list-decimal space-y-2 sm:space-y-3 pl-4 sm:pl-5 marker:font-bold marker:text-emerald-700">{children}</ol>,
  li: ({ children }) => <li className="pl-1">{children}</li>,
  strong: ({ children }) => <strong className="font-bold text-gray-900">{children}</strong>,
  a: ({ href, children }) => (
    <a href={href} className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-900" rel="noopener noreferrer">
      {children}
    </a>
  )
};

export default function ProductStory({ story }) {
  return (
    <div className="text-[15px] sm:text-base leading-relaxed sm:leading-8 text-gray-700">
      <Markdown components={components} skipHtml>
        {story}
      </Markdown>
    </div>
  );
}
