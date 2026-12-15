// Only these scripted lines can be spoken. Keys also identify the bundled audio clips.
export const npcLines = {
  cafe: {
    hello: 'Hey, welcome to Rawh Cafe! Grab any table you like.',
    back: 'Hey, good to see you again! Your usual table?',
    talk: 'What are you in the mood for today?',
    favorite: 'I make my chai with extra ginger. Try it with the grilled sandwich.',
    dessert: 'The chocolate cake is still warm. Want a slice?',
    music: 'You can play music here. The speakers are right by the counter.',
    waiting: 'I’ve got your order. I’ll bring it right over.',
    ready: 'I left it on your table. Dig in!',
    finished: 'Thanks for stopping by. Stay as long as you like!',
    'order-chai': 'One masala chai, coming up!',
    'order-coffee': 'One cappuccino. You got it!',
    'order-sandwich': 'I’ll get that sandwich on the grill.',
    'order-alfredo': 'One Alfredo pasta. Great choice!',
    'order-cake': 'Let me cut you a slice of cake.',
    'serve-chai': 'Here’s your chai. Careful, it’s hot!',
    'serve-coffee': 'Your cappuccino, with a little extra foam.',
    'serve-sandwich': 'Here’s your grilled sandwich. Enjoy!',
    'serve-alfredo': 'Your Alfredo pasta, fresh from the kitchen!',
    'serve-cake': 'Here’s your chocolate cake. Enjoy!'
  },
  restaurant: {
    hello: 'Welcome to Olive and Ember. Sit wherever you like!',
    back: 'Welcome back! Ready for something delicious?',
    talk: 'Hi there! Can I help you pick a dish?',
    favorite: 'I’d go for the Alfredo. We finish it with fresh Parmesan.',
    dessert: 'The lemon tart is my favorite. Just the right amount of zing.',
    light: 'Try the garden bowl, or the roasted tomato toast.',
    waiting: 'The kitchen’s working on it. Just a moment!',
    ready: 'Your dish is on the table. Enjoy!',
    finished: 'I hope you enjoyed that! There’s always room for dessert.',
    'order-salad': 'One garden bowl, coming right up.',
    'order-toast': 'Tomato toast. I’ll get that started.',
    'order-alfredo': 'One creamy Alfredo, coming up!',
    'order-tart': 'A slice of lemon tart. Lovely choice!',
    'serve-salad': 'Here’s your garden bowl. Enjoy!',
    'serve-toast': 'Roasted tomatoes on sourdough, just for you.',
    'serve-alfredo': 'Here’s your Alfredo pasta. Enjoy!',
    'serve-tart': 'And here’s that lemon tart!'
  },
  park: {
    hello: 'Hey! We’re the Willow Trio. Come on over!',
    back: 'Hey, you made it back for the next set!',
    talk: 'Good to see you! Got a request for the band?',
    request: 'Drop a song or playlist link in the park menu. We’ll play it here.',
    keys: 'I play the keys. Half our songs started with me messing around on this piano.',
    drums: 'I keep the beat. The birds around here do the backing vocals!'
  }
};

export const npcTopics = {
  cafe: {favorite:'What do you recommend?', dessert:'Anything sweet?', music:'Can I play music?'},
  restaurant: {favorite:'What’s your favorite?', light:'Something light?', dessert:'Any dessert?'},
  park: {request:'Request a song', keys:'Meet the pianist', drums:'Meet the drummer'}
};

export const npcNames = {
  cafe:'Ari · Rawh Cafe', restaurant:'Mira · Olive & Ember',
  park:'Jules · Guitar', keys:'Skye · Piano', drums:'Kit · Drums'
};

export function speakerFor(venue, line) {
  return venue==='park' && (line==='keys' || line==='drums') ? line : venue;
}
