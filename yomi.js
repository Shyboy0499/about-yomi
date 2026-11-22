// ---------------------------------------------------------------------------
// Everything about Yomi lives in this file. Edit it to make the site yours.
// Anything in [square brackets] is a blank waiting for the real answer; the
// site shows those as dotted "fill me in" spaces until you replace them.
// ---------------------------------------------------------------------------

export const yomi = {
    name: 'Yomi',

    // Shown under the big "Hi, I'm Yomi." in the first screen.
    tagline: 'Professional napper. Part-time hunter. Full-time cat.',

    // The "About me" paragraphs, written as Yomi.
    bio: [
        'I am a small cat with very big opinions — mostly about breakfast, sunbeams, and where you should be sitting (next to me).',
        'I run this house on a strict schedule of naps, snacks and zoomies. My human thinks they are in charge. It is adorable.',
    ],

    // Colours for the illustrated Yomi. Change them to match the real coat.
    look: {
        fur: '#a5aab1',       // main coat
        markings: '#666c74',  // stripes, ear tips, tail rings
        chest: '#f1eee9',     // chest, muzzle and paws
        eyes: '#9fd8a8',
        nose: '#e8919d',
    },

    // The pet passport (front of the flip card).
    passport: [
        ['Species', 'Cat'],
        ['Breed', '[breed]'],
        ['Birthday', '[birthday]'],
        ['Coat', '[coat colour]'],
        ['Home', '[home town]'],
    ],

    // Personality, out of 10 (back of the flip card). These are guesses.
    stats: [
        ['Curiosity', 9],
        ['Cuddles', 7],
        ['Zoomies', 8],
        ['Sass', 6],
        ['Appetite', 10],
    ],
    signatureMove: 'The slow blink',

    // "Things I love (and one I don't)". Icons: fish, feather, box, drop.
    favourites: [
        { icon: 'fish', label: 'Favourite food', value: '[favourite food]' },
        { icon: 'feather', label: 'Favourite toy', value: '[favourite toy]' },
        { icon: 'box', label: 'Best nap spot', value: '[best nap spot]' },
        { icon: 'drop', label: 'Sworn enemy', value: '[e.g. bath time]' },
    ],

    // A day with Yomi. Keep the four ids; change the times, titles and words.
    day: [
        { id: 'morning', time: '07:00', title: 'Breakfast', text: 'The most important meal of the day. Also the second, third and fourth.' },
        { id: 'noon', time: '12:00', title: 'Sunbeam nap', text: 'Wherever the sun lands is the best seat in the house. I checked.' },
        { id: 'afternoon', time: '16:00', title: 'Hunting hour', text: 'No yarn ball is safe. Fierce, focused, and mostly in charge.' },
        { id: 'night', time: '23:00', title: 'Lights out', text: 'Curled up, tail tucked, dreaming of tomorrow’s adventures.' },
    ],

    // Photos live in images/ as 01.jpg … 41.jpg (png works too).
    // Captions are optional: add any you like, keyed by the photo number.
    photos: {
        count: 41,
        extensions: ['jpg', 'jpeg', 'png', 'webp'],
        captions: {
            // '01': 'First day home',
        },
    },

    // What Yomi "says" when someone taps to pet.
    petLines: ['purrrr…', 'mrrp!', 'more chin scratches please', 'okay, one more', 'prrrt?', 'you may continue', '♥'],
};
