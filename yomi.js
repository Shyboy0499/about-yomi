// ---------------------------------------------------------------------------
// Everything about Yomi lives in this file. Edit it to make the site yours.
// Anything in [square brackets] is a blank waiting for the real answer; the
// site shows those dimmed until you fill them in.
// ---------------------------------------------------------------------------

export const yomi = {
    name: 'Yomi',

    // Colours for the 3D Yomi (hex). Change them to match the real coat and eyes.
    look: {
        fur: 0x9aa0a8,       // main coat
        markings: 0x5d636b,  // ears, paws, tail tip
        eyes: 0x7ff5ef,
    },

    // The "Meet Yomi" card.
    profile: [
        ['Species', 'Cat'],
        ['Breed', '[breed]'],
        ['Birthday', '[birthday]'],
        ['Coat', '[coat colour]'],
        ['Favourite food', '[favourite food]'],
        ['Favourite toy', '[favourite toy]'],
        ['Best nap spot', '[best nap spot]'],
    ],

    // Character stats, out of 10. These are guesses: set Yomi's real ones.
    stats: [
        ['Curiosity', 9],
        ['Cuddles', 7],
        ['Zoomies', 8],
        ['Sass', 6],
        ['Appetite', 10],
    ],

    // A day in Yomi's life: four little scenes Yomi walks to and acts out.
    // Keep the four ids; change the times, titles, and words.
    day: [
        { id: 'morning', time: '07:00', title: 'Breakfast', text: 'The most important meal of the day. Also the second, third, and fourth.' },
        { id: 'noon', time: '12:00', title: 'Sunbeam nap', text: 'Wherever the sun lands, that is the best seat in the house.' },
        { id: 'afternoon', time: '16:00', title: 'Hunting hour', text: 'No yarn ball is safe. Fierce, focused, and mostly in charge.' },
        { id: 'night', time: '23:00', title: 'Lights out', text: 'Curled up, tail tucked, dreaming of tomorrow’s adventures.' },
    ],

    // What Yomi "says" when you tap to pet her.
    petLines: ['purrrr…', 'mrrp!', '♥', 'more chin scratches please', 'okay, one more', 'prrrt?'],
};
