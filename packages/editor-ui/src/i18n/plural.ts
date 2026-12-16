/** A count's text in its `one`, `few` and `many` forms. A language with fewer forms passes fewer, each
 *  missing one repeating the form before it: English passes `one` and `many`, Chinese one text. */
export const plural = (one: string, few = one, many = few) => ({ one, few, many });
