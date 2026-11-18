# John Smith - lab 3
count = 0
while count < 10:
    text = input("Number please: ")
    try:
        number = float(text)
    except ValueError:
        print("Invalid input")
        continue
    if number > 0:
        print("positive")
    else:
        print("negative")
    count += 1
