const alfredo = {name:'Alfredo pasta', icon:'🍝', description:'Fettuccine tossed in a creamy Parmesan sauce', style:'fork'};

export const diningMenus = {
  cafe: {
    chai: {name:'Masala chai', icon:'🍵', description:'Spiced tea', style:'sip'},
    coffee: {name:'Cappuccino', icon:'☕', description:'Coffee with steamed milk', style:'sip'},
    sandwich: {name:'Grilled sandwich', icon:'🥪', description:'Toasted bread with vegetables', style:'hands'},
    alfredo,
    cake: {name:'Chocolate cake', icon:'🍰', description:'A slice for the table', style:'fork'}
  },
  restaurant: {
    salad: {name:'Willow garden bowl', icon:'🥗', description:'Greens and cherry tomatoes', style:'fork'},
    toast: {name:'Roasted tomato toast', icon:'🍅', description:'Sourdough with roasted tomatoes', style:'hands'},
    alfredo,
    tart: {name:'Lemon tart', icon:'🥧', description:'Lemon custard and a buttery crust', style:'fork'}
  }
};
