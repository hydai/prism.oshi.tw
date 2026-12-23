/**
 * Client module: which fields of a Nova form hold what a lookup filled in, so that those values go when the video or
 * the channel that they are about goes from the URL field. For what a client module is, see
 * tools/shared/web/client/storage.ts. It takes the error off a field that it writes with the shell's
 * `clearFieldError`, so it runs on a shell page.
 *
 * A form asks what YouTube says of its URL, and fills in other fields from the answer. Such a field is the lookup's
 * while it still holds what was filled in. As soon as it holds anything else it is the visitor's, and nothing here
 * writes to it. An empty field is nobody's, and may be filled in.
 *
 * Declares:
 * - `initAutofill(inputs)`: `inputs` are the fields that a lookup may fill in. Writing them fires no event: the page
 *   brings its other parts in line. It returns:
 *   - `follow(now)`: `now` is what the URL field names, the ID of a video or the address of a channel, or null for
 *     nothing, which changes nothing. When it is another one than the last, the lookup's fields are emptied. Returns
 *     whether it is another one. A page calls it whenever the field may name something else: at its `input` event, and
 *     once the form was filled or emptied without one.
 *   - `fill(values)`: puts what a lookup says of what the URL field names, by field name, into the fields that are
 *     empty or the lookup's. A value that is empty or missing takes nothing away.
 *   - `kept()`: what to keep beside the values of the form, in a draft's `extra` or a stored submission's `resend`
 *     (./tracking.ts): `{ autofill: { from, fields } }`, the video or the channel and the names of the lookup's
 *     fields. null when no field is the lookup's.
 *   - `take(kept)`: takes that back, once the form holds the values it was kept with. It comes out of storage, where
 *     anything may have been written: a record of another shape, and a name that is not one of `inputs`, make no
 *     field the lookup's. Nor does null, or a `kept` without a record.
 */
export const AUTOFILL_JS = `
function initAutofill(inputs) {
  // The video or the channel that the URL field named last, or null. Whatever a lookup filled in is about it.
  var source = null;
  // For each field what a lookup put into it, or '' when it is not the lookup's.
  var filled = inputs.map(function () {
    return '';
  });

  function isFilled(index) {
    return filled[index] !== '' && inputs[index].value === filled[index];
  }

  function write(index, value) {
    inputs[index].value = value;
    // Read back: a field of dates or of URLs may hold it in another form, or not at all.
    filled[index] = inputs[index].value;
    clearFieldError(inputs[index]);
  }

  inputs.forEach(function (input, index) {
    input.addEventListener('input', function () {
      // For good: the same value, put back by hand, is the visitor's.
      if (!isFilled(index)) filled[index] = '';
    });
  });

  return {
    follow: function (now) {
      if (!now || now === source) return false;
      source = now;
      inputs.forEach(function (input, index) {
        if (isFilled(index)) write(index, '');
      });
      return true;
    },
    fill: function (values) {
      inputs.forEach(function (input, index) {
        var value = values[input.name];
        if (value && (!input.value || isFilled(index))) write(index, value);
      });
    },
    kept: function () {
      var names = inputs.filter(function (input, index) {
        return isFilled(index);
      }).map(function (input) {
        return input.name;
      });
      return names.length > 0 ? { autofill: { from: source, fields: names } } : null;
    },
    take: function (kept) {
      var record = (kept || {}).autofill || {};
      var isRecord = typeof record.from === 'string' && record.from !== '' && Array.isArray(record.fields);
      source = isRecord ? record.from : null;
      filled = inputs.map(function (input) {
        return isRecord && record.fields.indexOf(input.name) !== -1 ? input.value : '';
      });
    }
  };
}
`;
