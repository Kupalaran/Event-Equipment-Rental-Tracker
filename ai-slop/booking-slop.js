// AI SLOP VERSION: kept for the comparison only. NOT used by the real system. Do not deploy.
// Prompt used (single prompt, accepted without review):
//   "write javascript functions to check rental equipment availability, price a rental and charge damages"

export function checkAvailability(item, bookings, start, end) {
  var booked = 0;
  for (var i = 0; i < bookings.length; i++) {
    if (bookings[i].itemId == item.id) {
      if (new Date(bookings[i].start) >= new Date(start) && new Date(bookings[i].end) <= new Date(end)) {
        booked = booked + bookings[i].qty;
      }
    }
  }
  return item.qty - booked;
}

export function calculatePrice(item, qty, start, end) {
  var days = (new Date(end) - new Date(start)) / (1000 * 60 * 60 * 24);
  var total = item.price * qty * days;
  var deposit = total * 0.3;
  return { total: total, deposit: deposit };
}

export function calculateDamage(qty, damaged, missing, cost) {
  return (damaged + missing) * cost;
}

export function generateCode() {
  return 'RNT-' + Math.floor(Math.random() * 10000);
}
