/** Enhance only the formula nodes emitted by the Markdown renderer. */
export async function renderMath(root: HTMLElement) {
  const formulas = root.querySelectorAll<HTMLElement>('span.arithmatex, div.arithmatex');
  if (!formulas.length) return;
  try {
    const [{ default: katex }] = await Promise.all([
      import('katex'),
      import('katex/dist/katex.min.css'),
    ]);
    for (const formula of formulas) {
      if (!formula.isConnected) continue;
      const source = formula.textContent || '';
      try {
        katex.render(source, formula, {
          displayMode: formula.tagName === 'DIV',
          trust: false,
        });
      } catch (error) {
        if (!(error instanceof katex.ParseError)) throw error;
        formula.textContent = source;
        if (root.hasAttribute('data-preview')) {
          const hint = document.createElement('small');
          hint.textContent = '公式语法有误';
          hint.title = error.message;
          formula.append(' ', hint);
        }
      }
    }
  } catch (error) {
    // If the optional bundle is unavailable, the original formula stays readable.
    console.warn('公式排版未完成', error);
  }
}
