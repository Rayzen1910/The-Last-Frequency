PSX NIGHTMARES - FREE SAMPLE
by Oturan

1 PS1-style horror monster rigged, textured and animated.

FILES
  FBX/       mesh, skeleton, 8 clips and the texture in one file
  GLB/       the same as glTF 2.0 binary
  Textures/  one 256 x 256 PNG per monster
  Blend/     Blender source files, saved in Blender 5.3

CLIPS (30 fps, in place, no root motion)
  Loop:      Idle, Walk, Run
  One-shot:  Attack, Attack2, Scream, Hit (start and end on the first Idle frame), Death (ends on the floor)

MONSTERS
  name       tris  bones  height  walk m/s  run m/s   notes
  Gaunt      1202     24  1.79 m      0.60     2.72   starved, long-armed corpse
  Move the character at the walk / run speed above and planted feet do not slide.
  Height is in the idle pose.

CLIP LENGTH IN FRAMES
  name       Idle Walk  Run Att1 Att2 Scrm  Hit Death
  Gaunt        81   41   23   34   46   61   22   55

SHARP PS1 PIXELS (important)
  Unity:   select the texture, set Filter Mode to Point and Compression to None.
           If it is still inside the FBX, use the PNG from Textures, or Extract Textures on the model.
  Unreal:  open the texture, set Filter to Nearest and Compression to UserInterface2D (RGBA).
  Others:  use nearest-neighbour filtering and turn mipmaps off.

UNITY
  Imports as Generic with all clips. Turn on Loop Time for Idle, Walk and Run.
  The upright monsters also make a valid Humanoid avatar; extra bones (jaw, ears, belly mouth) are not part of Humanoid.
  Crawler, Hound and Widow are Generic only.
  Play the included clips as Generic. Humanoid is for retargeting other animations; the Maw's Death clip glitches in Humanoid.

UNREAL
  Import the FBX as a skeletal mesh with animations. The material and texture are created for you.

TESTED WITH
  Import tested in Unity 6 (6000.6), Unreal Engine 5.9 and Blender 5.3.

NOTES
  1 unit = 1 metre. Characters face -Y in Blender, forward (+Z) in Unity.
  Made with the help of AI tools (scripted modelling, texturing and animation in Blender).
