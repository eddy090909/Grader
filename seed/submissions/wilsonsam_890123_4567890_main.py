# Lab: sign of a number, ten times

tally = 0
while tally < 10:
    entry = input("Type a number: ")
    try:
        value = float(entry)
    except ValueError:
        print("Invalid input")
        continue

    if value > 0:
        print("positive")
    elif value < 0:
        print("negative")
    else:
        print("zero")
    tally += 1
