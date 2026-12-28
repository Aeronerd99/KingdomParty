// Things to draw. A bar separates other names that count as right; the first is the one shown.
const LIST = `
dragon, castle, crown, knight, wizard|sorcerer, witch, unicorn, mermaid, throne, drawbridge
treasure chest|treasure, magic wand|wand, sword, shield, bow and arrow, catapult, dungeon, tower, moat, flag|banner
king, queen, princess, jester, goblin, giant, fairy, ghost, skeleton, vampire
cauldron, potion, crystal ball, spell book, broomstick|broom, scarecrow, windmill, well, bridge, cave
campfire|bonfire, tent, lantern, candle, torch, map, compass, telescope, pirate, anchor
sailboat|sailing boat, lighthouse, island, volcano, waterfall, mountain, forest, desert, rainbow, lightning
snowman, snowflake, tornado, cloud, moon, sunrise, comet, planet, rocket, robot
astronaut|spaceman, alien, flying saucer|ufo, satellite, helicopter, hot air balloon, parachute, airplane|plane|aeroplane, train, tractor
bicycle|bike, motorcycle|motorbike, skateboard, roller skates, submarine, canoe|kayak, fire truck|fire engine, traffic light, steering wheel, wheelbarrow
cat, elephant, giraffe, kangaroo, penguin, octopus, shark, whale, dolphin, crocodile|alligator
lion, monkey, snake, turtle|tortoise, frog, rabbit|bunny, squirrel, hedgehog|porcupine, bat, owl
parrot, peacock, flamingo, swan, duck, chicken|hen, cow, horse, pig, sheep
camel, zebra, bear, fox, spider, butterfly, bee, ladybug|ladybird, snail, worm
crab, lobster, jellyfish, starfish, seahorse, dinosaur, spider web|cobweb, beehive, bird nest|nest, paw print
tree, cactus, mushroom, sunflower, rose, acorn, leaf, pumpkin, carrot, banana
apple, pineapple, watermelon, strawberry, cherry, grapes, lemon, corn|sweetcorn, onion, broccoli
pizza, hamburger|burger, hot dog, sandwich, spaghetti|pasta|noodles, taco, birthday cake|cake, cupcake|muffin, ice cream, lollipop
doughnut|donut, pretzel, popcorn, cheese, fried egg|egg, teapot, coffee cup|mug, milk carton|milk, frying pan, fork
umbrella, glasses, hat, boot, sock, mitten|glove, scarf, backpack, necklace, ring
toothbrush, bathtub|bath, toilet, soap bubbles|bubbles, mirror, comb, scissors, hammer, ladder, saw
key, door, window, chimney, fireplace, bed, pillow, chair, lamp, clock
book, pencil, envelope|letter, newspaper, camera, television|tv, telephone|phone, computer, light bulb, battery
guitar, piano, violin|fiddle, trumpet, drum, harp, bagpipes, whistle, bell, microphone
soccer ball|football, basketball, tennis racket, bowling, golf, fishing rod|fishing pole, trophy, medal, dartboard, chess
swing, slide, seesaw, sandcastle, kite, balloon, teddy bear, yo-yo, jigsaw puzzle|jigsaw|puzzle, dice
present|gift, fireworks, christmas tree, magnet, hourglass, scale|scales, stethoscope, tooth, skull, footprint
juggling, sneezing, sleepwalking, haircut, sunburn, tug of war, hide and seek, shadow, echo, snowball fight
`;

/** Each word's right answers. The first is the word itself. */
export const WORDS: readonly (readonly string[])[] = LIST.trim()
  .split(/[,\n]/)
  .map((entry) => entry.trim().split('|'));
