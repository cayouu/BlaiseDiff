/**
 * The tab must also work from right to left, for Arabic and Urdu: `left` and `right` are banned in
 * favour of the start and the end of the line, for instance `margin-inline-start`.
 *
 * @type {import('stylelint').Config}
 */
export default {
  extends: ['stylelint-config-recommended'],
  rules: {
    'property-disallowed-list': [
      ['/(^|-)(left|right)(-|$)/'],
      {
        message: (name) => `"${name}" does not follow the writing direction: use inline-start/end`,
      },
    ],
    'declaration-property-value-disallowed-list': [
      {
        '/^(text-align|float|clear)$/': ['left', 'right'],
        // Four values set the left and the right side apart.
        '/^(margin|padding|inset|border-(color|style|width|radius))$/': ['/^\\S+ \\S+ \\S+ \\S+$/'],
      },
      {
        message: (name, value) =>
          `"${name}: ${value}" does not follow the writing direction: use start/end`,
      },
    ],
  },
};
